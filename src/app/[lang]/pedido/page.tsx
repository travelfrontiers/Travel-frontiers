import { lisbonDay } from "@/lib/lisbon-day";
import type { Metadata } from "next";
import { generateMetadata as generateSeoMetadata } from "@/lib/seo";
import { isSiteLocale } from "@/lib/promotions";
import { notFound } from "next/navigation";
import Image from "next/image";
import TripRequestForm from "@/components/trip-request-form";

const pageCopy = {
  pt: {
    description: "Pede um orçamento de viagem à medida à Travel Frontiers. Indica o destino, as datas ou um período flexível e o orçamento por pessoa.",
    title: "Vamos planear a tua próxima viagem",
    intro: "Partilha algumas informações para eu preparar uma proposta à tua medida. Os campos assinalados com * são obrigatórios.",
  },
  en: {
    description: "Request a personalised travel quote from Travel Frontiers. Share your destination, fixed or flexible dates and budget per traveller.",
    title: "Let’s plan your next trip",
    intro: "Share a few details so I can prepare a proposal for you. Fields marked with * are required.",
  },
  fr: {
    description: "Demandez un devis de voyage sur mesure à Travel Frontiers. Précisez votre destination, vos dates fixes ou flexibles et votre budget par personne.",
    title: "Planifions votre prochain voyage",
    intro: "Partagez quelques informations pour que je puisse préparer une proposition sur mesure. Les champs marqués d’un * sont obligatoires.",
  },
};

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  if (!isSiteLocale(lang)) notFound();
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://promo.travelfrontiers.pt";
  return generateSeoMetadata({
    lang, title: pageCopy[lang].title, description: pageCopy[lang].description,
    url: new URL(`/${lang}/pedido`, site).href,
    alternatePaths: { pt: "/pt/pedido", en: "/en/pedido", fr: "/fr/pedido" },
  });
}

export default async function TripRequestPage({ params, searchParams }: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ destination?: string | string[] }>;
}) {
  const { destination } = await searchParams;
  const idea = typeof destination === "string" ? destination.replace(/\s+/g, " ").trim().slice(0, 240) : "";
  const { lang } = await params;
  const locale = (lang === "en" || lang === "fr" ? lang : "pt") as keyof typeof pageCopy;
  const copy = pageCopy[locale];
  return (
    <section className="mx-auto max-w-5xl px-4">
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <Image src="/travel-frontiers-logo-black.webp" alt="Travel Frontiers" width={330} height={180} className="mx-auto mb-6 h-auto w-64 object-contain" priority />
        <h1 className="text-3xl font-bold tracking-tight text-slate-950 public-dark:text-slate-100 sm:text-4xl">{copy.title}</h1>
        <p className="mt-4 leading-7 text-slate-600 public-dark:text-slate-300">{copy.intro}</p>
      </div>
      <div className="mx-auto max-w-3xl rounded-3xl border border-slate-200 public-dark:border-slate-700 bg-white public-dark:bg-[#1b2535] p-6 shadow-sm sm:p-10">
        <TripRequestForm key={idea} lang={locale} today={lisbonDay()} initialDestination={idea} />
      </div>
    </section>
  );
}
