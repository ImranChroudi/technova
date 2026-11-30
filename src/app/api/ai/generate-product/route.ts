import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { getCurrentUser } from "@/services/auth/authServerService";

export const runtime = "nodejs";
export const maxDuration = 60;

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_BYTES = 8 * 1024 * 1024; // 8 MB

const GeneratedSchema = z.object({
  name: z.string().min(1).max(200).nullable().optional(),
  short_description: z.string().max(600).nullable().optional(),
  detailed_description: z.string().max(6000).nullable().optional(),
  category: z.string().max(120).nullable().optional(),
  brand: z.string().max(120).nullable().optional(),
  specifications: z
    .array(z.object({ name: z.string().min(1).max(80), value: z.string().min(1).max(300) }))
    .optional()
    .default([]),
  seo_title: z.string().max(80).nullable().optional(),
  seo_description: z.string().max(180).nullable().optional(),
  unclear_image: z.boolean().optional().default(false),
  notes: z.string().max(600).nullable().optional(),
});

const SYSTEM_PROMPT = `You are an e-commerce product data assistant with vision capabilities.
You analyze a product image and produce accurate, structured product information for an admin catalog.

Strict rules:
- Do NOT invent specifications, brands, materials, dimensions, or technical details.
- Only state attributes that are directly observable/identifiable in the image or provided by the admin.
- If a brand/logo is not clearly identifiable, set brand to null.
- If the image is unclear, low-quality, or not a product, set unclear_image to true and explain in notes; still attempt best-effort fields.
- Preserve the admin-provided product name exactly when one is provided.
- Never modify or suggest a price.
- Return ONLY valid JSON matching the required schema. No markdown, no extra text.`;

function buildUserPrompt(name: string | undefined, price: number) {
  return `Admin-provided product name (optional, preserve exactly if provided): ${name ? `"${name}"` : "not provided"}
Admin-provided price (do not change, for context only): ${price}

Analyze the attached product image and return JSON with these fields:
- name: product name. If an admin name is provided, use it verbatim. Otherwise generate a concise, accurate product name.
- short_description: 1-2 sentence summary of what the product is.
- detailed_description: 3-5 sentences describing the product, its visible features, and intended use. Factual only.
- category: best-fit product category name.
- brand: brand name only if a logo/brand text is clearly identifiable in the image; otherwise null.
- specifications: array of { name, value } for only observable attributes (e.g. color, approximate size, material if identifiable). Empty array if none.
- seo_title: SEO-optimized title under 60 characters.
- seo_description: SEO meta description under 160 characters.
- unclear_image: boolean indicating whether the image is unclear/low-quality/not a product.
- notes: optional note for the admin (e.g. "Image is blurry; verify details").`;
}

async function fetchImageFromUrl(url: string): Promise<{ buffer: Buffer; mime: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid image URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Image URL must use http or https");
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`);
  const mime = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_MIME.has(mime)) throw new Error(`Unsupported image type: ${mime || "unknown"}`);
  const arrayBuffer = await res.arrayBuffer();
  if (arrayBuffer.byteLength === 0) throw new Error("Empty image");
  if (arrayBuffer.byteLength > MAX_BYTES) throw new Error("Image too large");
  return { buffer: Buffer.from(arrayBuffer), mime };
}

export async function POST(req: NextRequest) {
  try {
    // Admin authorization (never trust frontend role claims)
    const currentUser = await getCurrentUser();
    if (!currentUser || currentUser.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized: admin access required" }, { status: 403 });
    }

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
    }

    const formData = await req.formData();
    const nameRaw = formData.get("name");
    const priceRaw = formData.get("price");
    const file = formData.get("file");
    const imageUrlRaw = formData.get("image_url");

    const name = typeof nameRaw === "string" ? nameRaw.trim().slice(0, 200) : undefined;
    const priceStr = typeof priceRaw === "string" ? priceRaw.trim() : "";
    const price = Number(priceStr);
    if (!priceStr || !Number.isFinite(price) || price <= 0) {
      return NextResponse.json({ error: "A valid positive price is required" }, { status: 400 });
    }

    let buffer: Buffer;
    let mime: string;
    if (file instanceof File) {
      mime = (file.type || "").toLowerCase();
      if (!ALLOWED_MIME.has(mime)) {
        return NextResponse.json({ error: `Unsupported image type: ${mime || "unknown"}` }, { status: 400 });
      }
      if (file.size === 0) {
        return NextResponse.json({ error: "Empty image file" }, { status: 400 });
      }
      if (file.size > MAX_BYTES) {
        return NextResponse.json({ error: "Image file too large (max 8MB)" }, { status: 400 });
      }
      buffer = Buffer.from(await file.arrayBuffer());
    } else if (typeof imageUrlRaw === "string" && imageUrlRaw.trim()) {
      try {
        const fetched = await fetchImageFromUrl(imageUrlRaw.trim());
        buffer = fetched.buffer;
        mime = fetched.mime;
      } catch (e: any) {
        return NextResponse.json({ error: e?.message || "Failed to fetch image" }, { status: 400 });
      }
    } else {
      return NextResponse.json({ error: "A product image is required" }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "Gemini API is not configured" }, { status: 500 });
    }

    const model = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });

    const base64 = buffer.toString("base64");
    let rawText = "";
    try {
      const result = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              { text: buildUserPrompt(name, price) },
              { inlineData: { mimeType: mime, data: base64 } },
            ],
          },
        ],
        config: {
          systemInstruction: SYSTEM_PROMPT,
          responseMimeType: "application/json",
          temperature: 0.2,
        },
      });
      rawText = result.text || "";
    } catch (e: any) {
      console.error("Gemini generate failed:", e);
      const status = e?.status || e?.response?.status;
      if (status === 429) {
        return NextResponse.json({ error: "Gemini rate limit exceeded. Please try again later." }, { status: 429 });
      }
      if (status === 401 || status === 403) {
        return NextResponse.json({ error: "Gemini authentication failed. Check API key." }, { status: 502 });
      }
      return NextResponse.json({ error: e?.message || "Gemini request failed" }, { status: 502 });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      console.error("Gemini returned non-JSON:", rawText);
      return NextResponse.json({ error: "AI returned invalid JSON. Please retry." }, { status: 502 });
    }

    const validated = GeneratedSchema.safeParse(parsed);
    if (!validated.success) {
      console.error("Gemini schema validation failed:", validated.error.flatten());
      return NextResponse.json(
        { error: "AI response failed validation", details: validated.error.flatten() },
        { status: 502 },
      );
    }

    const data = validated.data;

    // Preserve admin-provided name
    const finalName = name && name.length > 0 ? name : (data.name || "").trim() || null;

    const specifications = (data.specifications || []).filter(
      (s) => s && s.name && s.value,
    );

    return NextResponse.json({
      name: finalName,
      short_description: data.short_description?.trim() || null,
      detailed_description: data.detailed_description?.trim() || null,
      category: data.category?.trim() || null,
      brand: data.brand?.trim() || null,
      specifications,
      seo_title: data.seo_title?.trim() || null,
      seo_description: data.seo_description?.trim() || null,
      unclear_image: !!data.unclear_image,
      notes: data.notes?.trim() || null,
      // price is never modified by AI
    });
  } catch (e: any) {
    console.error("generate-product error:", e);
    return NextResponse.json({ error: e?.message || "Failed to generate product" }, { status: 500 });
  }
}
