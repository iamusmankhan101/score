import Link from "next/link";
import Image from "next/image";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import { pageMetadata, webPageJsonLd } from "../../lib/seo";
import styles from "./guides.module.css";
import { guides, shotSrc } from "./data";

export const metadata = pageMetadata({
  title: "Salon Central How-to Guides",
  description: "Step-by-step guides for Salon Central: bookings, POS, leads, website forms, Facebook Lead Ads, staff, inventory, payroll, loyalty, and reports.",
  path: "/guides",
});

export default function GuidesPage() {
  const schema = webPageJsonLd({ name: "Salon Central How-to Guides", description: "Step-by-step guides for every Salon Central feature.", path: "/guides" });
  return <><Navbar /><main className={styles.page}>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
    <header className={styles.hero}>
      <div><p className={styles.eyebrow}>SALON CENTRAL ACADEMY</p><h1>How to run your salon<br /><em>one feature at a time.</em></h1><p className={styles.heroText}>Practical guides for bookings, payments, leads, staff, inventory, payroll, loyalty, and every workflow inside Salon Central.</p><Link href="/#features" className={styles.backLink}>Explore all features →</Link></div>
      <div className={styles.videoCard}><video controls preload="metadata" poster="/og-image.jpg" className={styles.video}><source src="/salon central demo.mp4" type="video/mp4" />Your browser does not support video playback.</video><span>Watch the product tour</span></div>
    </header>
    <section className={styles.guideGrid} aria-label="Feature how-to guides">{guides.map((guide, index) => <article className={styles.guide} key={guide.slug}><Link href={`/guides/${guide.slug}`} className={styles.guideVisual}><span className={styles.number}>{String(index + 1).padStart(2, "0")}</span><Image src={shotSrc(guide.hero)} alt={`${guide.title} screen in Salon Central`} width={1235} height={662} className={styles.asset} /></Link><div className={styles.guideContent}><p className={styles.kicker}>{guide.kicker}</p><h2>{guide.title}</h2><p className={styles.body}>{guide.body}</p><Link className={styles.guideLink} href={`/guides/${guide.slug}`}>Open step-by-step guide →</Link></div></article>)}</section>
    <section className={styles.bottomCta}><p className={styles.eyebrow}>READY TO TRY IT?</p><h2>See your salon workflow in action.</h2><Link href="/#demo" className={styles.cta}>Book a free demo →</Link></section>
  </main><Footer /></>;
}
