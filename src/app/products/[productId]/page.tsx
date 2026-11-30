import { notFound } from "next/navigation";
import ProductDetailsClient from "./ProductDetailsClient";
import { productServerService } from "@/services/product/productServerService";
import { Metadata } from "next";

interface ProductDetailsPageProps {
  params: Promise<{
    productId: string;
  }>;
}

export async function generateMetadata(
  { params } : ProductDetailsPageProps
): Promise<Metadata> {

  const { productId } = await params;

  const product = await productServerService.getProductById(productId);

  if (!product) {
    return {
      title: "Product Not Found",
    };
  }

  const title = product.seo_title || `${product.title} | My Store`;
  const description = (product.seo_description || product.description || "").slice(0, 160);
  const image = product.image || "/placeholder-product.jpg";

  return {
    title,
    description,
    keywords: [product.title, product.brand, product.category?.name].filter(Boolean) as string[],
    openGraph: {
      title: product.seo_title || product.title,
      description,
      images: [
        {
          url: image,
          alt: product.title,
        },
      ],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: product.seo_title || product.title,
      description,
      images: [image],
    },
  };
}



export default async function ProductDetailsPage({
  params,
}: ProductDetailsPageProps) {
  const resolvedParams = await params;
  const product = await productServerService.getProductById(
    resolvedParams.productId,
  );

  if (!product) {
    notFound();
  }

  return <ProductDetailsClient product={product} />;
}
