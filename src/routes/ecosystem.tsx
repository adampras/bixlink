import { EcoMarketingPlan } from '@/components/EcoMarketingPlan';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { ecosystemDescription, ecosystemHead, ecosystemSchema, ecosystemTechnology } from '@/lib/ecosystem-seo';
import { ECO_PILLARS, EcoPillars } from '@/components/EcoPillars';
import type { CSSProperties } from 'react';
import '@/components/page-tidy.css';

export const Route = createFileRoute('/ecosystem')({
  head: () => ({
    ...ecosystemHead('/ecosystem', 'Ekosistem & Teknologi BIXLINK — BIX CALL, BIXGO, BIXMALL, BIXTOK, BIXCARE, BIX GOLD & BIX PAY', ecosystemDescription),
    scripts: [{ type: 'application/ld+json', children: JSON.stringify(ecosystemSchema) }],
  }),
  component: EcosystemOverview,
});

function EcosystemOverview() {
  return <main className="eco-page min-h-screen bg-background text-foreground">
    <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-6"><Link to="/" className="font-display text-xl font-bold">BIXLINK</Link><Button asChild variant="outline"><Link to="/call">BIX CALL</Link></Button></header>
    <section className="mx-auto max-w-5xl px-5 pb-8 pt-6">
      <p className="text-sm text-primary">Komunikasi · Mobilitas · Komunitas · Teknologi</p>
      <h1 className="mt-4 font-display text-3xl font-bold md:text-5xl">Ekosistem & Teknologi BIXLINK</h1>
      <p className="eco-intro mt-5 max-w-3xl text-muted-foreground">BIXLINK menghubungkan komunikasi, perjalanan dan konten komunitas dalam satu akun. Anda dapat mengenal layanan sehari-hari terlebih dahulu; membuka informasi ekosistem tidak mengharuskan pembelian paket staking.</p>
    </section>
    <EcoPillars/>
    <section className="mx-auto max-w-5xl border-t border-border px-5 py-10">
      <h2 className="font-display text-2xl font-bold">Rincian layanan</h2>
      <dl className="ecd-grid mt-5">
        {ECO_PILLARS.map(item => <div key={item.name} className="ecd-card" style={{ '--ecp-h': item.hue } as CSSProperties}><dt><span className="ecd-name">{item.name}</span><span className="ecd-tag">{item.tag}</span></dt><dd>{item.body}</dd></div>)}
      </dl>
    </section>
    <section className="mx-auto max-w-5xl border-t border-border px-5 py-10">
      <h2 className="font-display text-2xl font-bold">Teknologi di balik BIXLINK</h2>
      <dl className="ecd-grid mt-5">
        {ecosystemTechnology.map(t => <div key={t.title} className="ecd-card ecd-card--tech"><dt><span className="ecd-name">{t.title}</span></dt><dd>{t.body}</dd></div>)}
      </dl>
    </section>
    <footer className="mx-auto max-w-5xl space-y-4 border-t border-border px-5 py-8 text-sm leading-7 text-muted-foreground">
      <p>BIXLINK juga memiliki fitur staking internal yang terpisah dari kegunaan komunikasi dan mobilitas. Model finansial bersifat prelaunch/non-custodial; proyeksi bukan jaminan keuntungan. Ketersediaan layanan dan ketentuan dapat berubah sesuai pengaturan resmi.</p>
      <nav className="flex flex-wrap gap-5"><Link to="/about">Tentang & dukungan</Link><Link to="/terms">Ketentuan</Link><Link to="/privacy">Privasi</Link><Link to="/risk">Risiko</Link></nav>
    </footer>
  <EcoMarketingPlan/></main>;
}