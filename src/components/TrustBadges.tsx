import { Truck, ShieldCheck, RotateCcw, CreditCard } from "lucide-react";

const items = [
  { icon: Truck, title: "Free shipping", desc: "On orders over $50" },
  { icon: RotateCcw, title: "Easy returns", desc: "30-day return policy" },
  { icon: ShieldCheck, title: "Secure checkout", desc: "SSL encrypted payments" },
  { icon: CreditCard, title: "Flexible payment", desc: "All major cards accepted" },
];

export function TrustBadges() {
  return (
    <section className="relative border-y border-border/60 bg-muted/25">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/30 to-transparent" />
      <div className="container mx-auto grid grid-cols-2 gap-x-5 gap-y-6 px-4 py-8 md:grid-cols-4 md:py-9">
        {items.map(({ icon: Icon, title, desc }, i) => (
          <div key={title} className="group flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/15 to-accent/10 text-primary shadow-sm transition-all duration-300 group-hover:-translate-y-0.5 group-hover:shadow-md">
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{title}</p>
              <p className="truncate text-xs text-muted-foreground">{desc}</p>
            </div>
            {i < items.length - 1 && (
              <span className="ml-4 hidden h-8 w-px bg-border lg:block" />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
