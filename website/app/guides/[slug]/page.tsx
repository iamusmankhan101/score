import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import Navbar from "../../../components/Navbar";
import Footer from "../../../components/Footer";
import { pageMetadata } from "../../../lib/seo";
import { guides, shotSrc } from "../data";
import styles from "../guides.module.css";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return guides.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const guide = guides.find((g) => g.slug === slug);
  return guide ? pageMetadata({ title: `${guide.title} | Salon Central Guides`, description: guide.body, path: `/guides/${guide.slug}` }) : {};
}

export default async function GuideDetailPage({ params }: Props) {
  const { slug } = await params;
  const index = guides.findIndex((g) => g.slug === slug);
  if (index < 0) notFound();
  const guide = guides[index];
  const prev = guides[index - 1];
  const next = guides[index + 1];

  return <><Navbar /><main className={styles.detailPage}>
    <div className={styles.detailWrap}>
      <Link href="/guides" className={styles.detailBack}>← All guides</Link>
      <header className={styles.detailHeader}>
        <p className={styles.eyebrow}>{guide.kicker}</p>
        <h1>{guide.title}</h1>
        <p className={styles.detailIntro}>{guide.body}</p>
        <div className={styles.detailMeta}><span>{guide.steps.length} steps</span><span>Real app screenshots</span><span>Client details blurred</span></div>
      </header>
      <ol className={styles.detailSteps} aria-label={`${guide.title} step-by-step guide`}>
        {guide.steps.map((step, i) => <li className={styles.detailStep} key={step.text}>
          <span className={styles.stepDot} aria-hidden="true">{i + 1}</span>
          <div className={styles.stepBody}>
            <h2>Step {i + 1}</h2>
            <p>{step.text}</p>
            {step.shot && <Image src={shotSrc(step.shot)} alt={`Step ${i + 1}: ${step.text}`} width={1235} height={662} className={styles.shot} priority={i === 0} sizes="(max-width: 920px) 100vw, 860px" />}
          </div>
        </li>)}
      </ol>
      <nav className={styles.detailNav} aria-label="More guides">
        {prev && <Link href={`/guides/${prev.slug}`}><small>← Previous guide</small>{prev.title}</Link>}
        {next && <Link href={`/guides/${next.slug}`} className={styles.next}><small>Next guide →</small>{next.title}</Link>}
      </nav>
      <section className={styles.bottomCta}><p className={styles.eyebrow}>SEE IT LIVE</p><h2>Want us to set this up with you?</h2><Link href="/#demo" className={styles.cta}>Book a free demo →</Link></section>
    </div>
  </main><Footer /></>;
}
