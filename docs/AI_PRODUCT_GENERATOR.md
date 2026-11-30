# AI Product Generator — Technical Report

## A. Implementation steps

1. Inspected the existing project structure, admin product management page (`src/app/admin/products/page.tsx`), `ProductFormModal` component, admin product service, storage service, auth server service, and Supabase schema.
2. Identified the existing AI integration pattern: `/api/ai/enhance-product`, `/api/ai/generate-image`, `/api/ai/remove-bg` routes using `GEMINI_API_KEY` and Gemini REST API.
3. Verified Gemini model availability by calling the Gemini REST API with `gemini-flash-lite-latest` using an inline image and `responseMimeType: application/json`. Confirmed image understanding + structured JSON work on the free tier.
4. Installed the official Google Gemini SDK (`@google/genai`) and verified it works with `httpOptions: { apiVersion: "v1beta" }`.
5. Inspected the `products` table columns in the live Supabase database; confirmed no fields for short description, brand, specifications, SEO title/description. Decided to add columns via migration (no duplicate tables).
6. Created migration `supabase/migrations/20261130_add_ai_product_fields.sql` adding `short_description`, `brand`, `specifications` (JSONB), `seo_title`, `seo_description`.
7. Updated `src/types.ts` (`ProductType`) and `src/services/admin/adminProductService.ts` (`CreateProductData`) to include the new fields.
8. Created the backend route `src/app/api/ai/generate-product/route.ts`:
   - Admin authorization via `getCurrentUser()` server-side.
   - Multipart form-data handling (image file or image URL).
   - Image MIME type and size validation.
   - Price validation (required, positive number).
   - Optional product name preservation.
   - Gemini SDK call with system instruction + user prompt + inline image.
   - Structured JSON output via `responseMimeType: application/json`.
   - Zod validation of Gemini's response.
   - Error handling for Gemini failures and rate limits.
9. Updated `ProductFormModal.tsx`:
   - Added `generatingProduct` loading state and overlay.
   - Added `handleGenerateProduct` handler that sends image, name, price to the new route and populates editable fields.
   - Added "Generate with AI" button with loading state and disabled logic.
   - Added editable fields: short description, brand, specifications, SEO title, SEO description.
   - Updated `handleSubmit` to include new fields and parse specifications text into an array.
10. Fixed a pre-existing build issue in `VisualSearch.tsx` (unused `usePathname`/`useSearchParams` and leftover debug lines) so the project builds.
11. Ran `npm run build` successfully.
12. Tested the route end-to-end as an admin user (unauthorized returns 403; authorized returns structured JSON).

## B. Files modified

- `src/types.ts` — Extended `ProductType` with `short_description`, `brand`, `specifications`, `seo_title`, `seo_description`.
- `src/services/admin/adminProductService.ts` — Extended `CreateProductData` with the new fields; `createProduct`/`updateProduct` pass them through to Supabase.
- `src/app/api/ai/generate-product/route.ts` — **New.** Backend endpoint for AI product generation (admin-only, image validation, Gemini SDK, Zod validation).
- `src/components/admin/ProductFormModal.tsx` — Added AI generation button, loading overlay, new editable fields, and submit handling.
- `src/components/VisualSearch.tsx` — Removed unused imports/variables and debug lines to fix build.
- `supabase/migrations/20261130_add_ai_product_fields.sql` — **New.** Migration adding AI product columns.
- `supabase/schema.sql` — Updated `products` table definition to include new columns.
- `package.json` / `package-lock.json` — Added `@google/genai`.
- `docs/AI_PRODUCT_GENERATOR.md` — This report.

## C. Dependencies

- `@google/genai` (^3.6.1) — Official Google Gemini SDK. Used server-side to call Gemini with image input and structured JSON output. Required by the task ("Use the official Google Gemini SDK").

## D. AI integration

### How the image is sent to Gemini
The backend route accepts `multipart/form-data`. It reads either an uploaded `file` or an `image_url`. The file bytes are validated (MIME type + size), then converted to base64 and sent as an `inlineData` part (`{ mimeType, data }`) in the Gemini `contents` array using `@google/genai`. For URLs, the server fetches the image first (http/https only, with timeout) and validates MIME/size before base64-encoding.

### How Gemini analyzes the image
Gemini's vision model receives the image plus a text prompt. The system instruction constrains it to factual, observable attributes only and forbids inventing specs/brands/materials. It returns product copy and metadata.

### How the product information is generated
The user prompt includes the optional admin-provided name (to preserve) and the required price (context only, never changed). Gemini generates: name, short_description, detailed_description, category, brand (only if identifiable), specifications (array of {name,value}), seo_title, seo_description, plus unclear_image and notes.

### How structured JSON is returned and validated
The SDK call uses `config.responseMimeType = "application/json"`. The returned text is parsed with `JSON.parse` and validated with a Zod schema (`GeneratedSchema`). Invalid responses return HTTP 502 with an error. The admin-provided name overrides the generated name when present.

### How API errors and quota limits are handled
Gemini SDK errors are caught. HTTP 429 maps to "rate limit exceeded" (429). 401/403 maps to authentication failure (502). Other errors return the message with 502. Invalid JSON or schema validation failures return 502. Missing API key returns 500.

## E. Database and storage

- Reuses the existing `products` table; no duplicate tables created.
- Migration adds optional columns: `short_description TEXT`, `brand TEXT`, `specifications JSONB`, `seo_title TEXT`, `seo_description TEXT`.
- RLS policy `products_admin_write` already restricts writes to admins; new columns inherit table-level RLS.
- Storage: image upload still uses the existing `/api/upload` route and Supabase Storage buckets. AI generation does not upload the image; the image is uploaded to Supabase Storage only when the admin clicks "Save Product" (existing flow in `ProductFormModal.handleSubmit`).
- `adminProductService.createProduct` passes all fields (including new ones) to Supabase insert.

## F. Security

- API key (`GEMINI_API_KEY`) is read only in server-side route code; never sent to the frontend.
- Admin authorization is verified server-side via `getCurrentUser()` checking `role === "admin"`; frontend role claims are never trusted.
- Image validation: MIME type whitelist (jpeg/png/webp/gif) and 8 MB max size, for both uploaded files and fetched URLs.
- URL fetching: only http/https, with a 15s timeout and size/MIME validation (mitigates SSRF/abuse).
- Price validation: required, finite, positive number, validated on the server.
- Gemini response validation: `JSON.parse` + Zod schema before returning to frontend.
- Database access protected by existing Supabase RLS policies (admin-only writes).

## G. Prompts used

### Main development prompt

```
# Task: Implement an AI Product Generator in My E-commerce Website

Act as a senior full-stack developer and AI integration engineer.

I have an existing e-commerce website built with Next.js and Supabase. I want to add an AI-powered feature to my admin dashboard that automatically generates product information from an uploaded product image.

## 1. Main Objective

Allow administrators to upload a product image, enter the product name (optional) and price, and use AI to automatically generate the remaining product information.

Use Google Gemini API, preferably a model available in the free tier that supports image understanding and text generation.

Official documentation:
- https://ai.google.dev/gemini-api/docs
- https://ai.google.dev/gemini-api/docs/image-understanding

Check the current documentation and model availability before implementation. Do not assume a model name or free-tier quota without verification.

## 2. Expected Workflow

1. Admin opens the Add Product page.
2. Admin uploads a product image.
3. Admin enters:
   - Product name (optional).
   - Product price (required).
4. Admin clicks "Generate with AI".
5. The backend sends the image and provided information to Gemini.
6. Gemini analyzes the image and generates:
   - Product name.
   - Short description.
   - Detailed description.
   - Product category.
   - Brand (only if identifiable).
   - Product characteristics and specifications.
   - SEO title.
   - SEO description.
7. AI returns structured JSON.
8. The frontend displays the generated information in editable form fields.
9. Admin reviews and modifies the generated information.
10. Admin clicks "Save Product".
11. The image is uploaded to Supabase Storage and the product information is saved in the existing Supabase products table.

## 3. Important Requirements

### AI integration
- Use the official Google Gemini SDK.
- Keep the API key exclusively on the server.
- Never expose API keys in frontend code.
- Use structured JSON output.
- Do not invent product specifications, brands, materials, or technical details.
- Preserve the admin-provided product name if one is entered.
- Never modify the admin-provided price.
- Handle unclear or low-quality images appropriately.

### Frontend
- Follow the existing design system and UI components.
- Make the interface responsive.
- Add image preview before generation.
- Add loading states during AI processing.
- Display clear error messages.
- Allow administrators to edit all generated fields.
- Provide a regeneration option.
- Do not automatically publish products without administrator approval.

### Supabase
- Reuse the existing products table and storage configuration.
- Inspect the current database schema before making changes.
- Do not create duplicate tables unnecessarily.
- Follow existing authentication and authorization rules.
- Ensure only authorized administrators can generate and save products.

### Security
- Validate image MIME type and file size.
- Validate the price on the server.
- Validate Gemini's response before saving.
- Never trust frontend-provided admin roles.
- Apply appropriate Supabase RLS policies.

## 4. Development Rules

Before changing any code:

1. Inspect the existing project structure.
2. Identify the current Add Product page and its components.
3. Inspect the existing products table and Supabase Storage buckets.
4. Understand the existing authentication and admin authorization system.
5. Identify reusable components and existing conventions.

Do not rewrite existing functionality unnecessarily.

Do not replace the current architecture or introduce unnecessary dependencies.

Implement the feature in small, organized steps.

## 5. Mandatory Documentation of Your Work

After completing the implementation, create a detailed technical report containing:

### A. Implementation steps
Explain every step you followed, in chronological order.

### B. Files modified
List every file created or modified and explain its responsibility.

### C. Dependencies
List the packages installed and explain why each one is needed.

### D. AI integration
Explain:
- How the image is sent to Gemini.
- How Gemini analyzes the image.
- How the product information is generated.
- How structured JSON is returned and validated.
- How API errors and quota limits are handled.

### E. Database and storage
Explain how the existing Supabase database and Storage are used.

### F. Security
Explain how the API key, admin permissions, image validation, and database access are protected.

### G. Prompts used
Provide the COMPLETE prompts used to implement this feature, including:
- The main development prompt.
- The Gemini system/instruction prompt.
- The product image analysis prompt.
- Any additional prompts used during implementation.

Do not simply summarize the prompts. Include their complete text.

### H. Testing
Provide the testing steps and test cases, including:
- Image with a provided product name.
- Image without a product name.
- Invalid image.
- Missing price.
- Unclear product image.
- Gemini API failure.
- Unauthorized user.
- Successful product creation.

### I. Final setup instructions
Explain how to:
- Obtain a Gemini API key.
- Configure environment variables.
- Run the project locally.
- Test the AI generator.
- Deploy the feature to production.

## 6. Final Instruction

Do not start coding immediately.

First, inspect my existing project and present:

1. Your understanding of the existing architecture.
2. Your proposed implementation approach.
3. The exact files you expect to modify or create.
4. Any database changes required.
5. Potential risks or compatibility issues.

Wait for my approval before making changes.

After approval, implement the feature and provide the complete technical documentation described above.
```

### Gemini system/instruction prompt

```
You are an e-commerce product data assistant with vision capabilities.
You analyze a product image and produce accurate, structured product information for an admin catalog.

Strict rules:
- Do NOT invent specifications, brands, materials, dimensions, or technical details.
- Only state attributes that are directly observable/identifiable in the image or provided by the admin.
- If a brand/logo is not clearly identifiable, set brand to null.
- If the image is unclear, low-quality, or not a product, set unclear_image to true and explain in notes; still attempt best-effort fields.
- Preserve the admin-provided product name exactly when one is provided.
- Never modify or suggest a price.
- Return ONLY valid JSON matching the required schema. No markdown, no extra text.
```

### Product image analysis prompt (user prompt)

```
Admin-provided product name (optional, preserve exactly if provided): {name or "not provided"}
Admin-provided price (do not change, for context only): {price}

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
- notes: optional note for the admin (e.g. "Image is blurry; verify details").
```

### Additional prompts used during implementation

Inspection/understanding prompt used to explore the codebase (internal):
```
Inspect the existing project structure, identify the Add Product page and components, inspect the products table and storage buckets, understand auth/admin authorization, identify reusable components and conventions. Present understanding, proposed approach, files to modify, DB changes, and risks before coding.
```

## H. Testing

### Test cases

1. Image with a provided product name
   - Upload a clear product image, enter a name and price, click Generate.
   - Expected: name is preserved exactly; other fields populated; editable.
2. Image without a product name
   - Upload a clear product image, leave name empty, enter price.
   - Expected: AI generates a name; fields populated.
3. Invalid image
   - Upload a non-image file or an oversized image.
   - Expected: frontend/server rejects with clear error message.
4. Missing price
   - Leave price empty, click Generate.
   - Expected: button disabled / server returns 400 "A valid positive price is required".
5. Unclear product image
   - Upload a blank/black/blurry image.
   - Expected: `unclear_image: true`, notes provided, toast warning, fields best-effort.
6. Gemini API failure
   - Use an invalid API key or simulate network error.
   - Expected: route returns 502/500 with error message; frontend shows toast error.
7. Unauthorized user
   - Call `/api/ai/generate-product` without an admin session.
   - Expected: 403 "Unauthorized: admin access required".
8. Successful product creation
   - Generate details, review/edit, click Save Product.
   - Expected: image uploaded to Supabase Storage, product inserted into `products` table with all fields; success toast; product appears in list.

### Testing steps

1. Apply the migration SQL in Supabase.
2. Set environment variables (see I).
3. Run `npm install` and `npm run dev`.
4. Sign in as an admin user.
5. Go to Admin → Products → Add Product.
6. Upload an image, enter price (and optional name), click "Generate with AI".
7. Verify loading overlay and populated editable fields.
8. Edit fields as needed, click "Create product".
9. Verify product appears in the list and image is stored.

## I. Final setup instructions

### Obtain a Gemini API key
1. Go to https://aistudio.google.com/apikey.
2. Create an API key (free tier available).
3. Ensure the project has access to a free-tier vision model (e.g., `gemini-flash-lite-latest`).

### Configure environment variables
Add to `.env.local`:
```
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-flash-lite-latest
```
(Keep `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` as existing.)

### Run the project locally
```
npm install
npm run dev
```
Open http://localhost:3000, sign in as admin, go to Admin → Products.

### Test the AI generator
Follow the testing steps in section H.

### Deploy to production
1. Apply the migration SQL to the production Supabase database.
2. Set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`) in the hosting provider's environment variables.
3. Ensure Supabase Storage buckets and RLS policies are configured.
4. Deploy the Next.js app (`npm run build` then `npm run start` or platform deploy).
5. Verify admin-only access and end-to-end generation in production.
