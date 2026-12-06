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
  const guide = guides.find((g) => g.slug === slug);
  if (!guide) notFound();

  return <><Navbar /><main className={styles.detailPage}>
    <div className={styles.detailWrap}>
      <Link href="/guides" className={styles.detailBack}>← Back to all guides</Link>
      <header className={styles.detailHeader}>
        <div><p className={styles.eyebrow}>{guide.kicker}</p><h1>{guide.title}</h1><p className={styles.detailIntro}>{guide.body}</p></div>
        <div className={styles.detailHero}><Image src={shotSrc(guide.hero)} alt={`${guide.title} screen in Salon Central`} width={1235} height={662} className={styles.shot} priority /></div>
      </header>
      <section className={styles.walkthrough} aria-label={`${guide.title} step-by-step guide`}>
        <div className={styles.walkthroughHeading}><p className={styles.eyebrow}>STEP-BY-STEP</p><h2>Set it up in {guide.steps.length} simple steps</h2><p>Follow each step in order. Screenshots are from the real Salon Central app; client details are blurred.</p></div>
        <ol className={styles.detailSteps}>{guide.steps.map((step, i) => <li className={`${styles.detailStep} ${step.shot ? "" : styles.noShot}`} key={step.text}><div className={styles.detailStepText}><span className={styles.stepNumber}>{String(i + 1).padStart(2, "0")}</span><div><h3>Step {i + 1}</h3><p>{step.text}</p></div></div>{step.shot && <Image src={shotSrc(step.shot)} alt={`Step ${i + 1}: ${step.text}`} width={1235} height={662} className={styles.shot} />}</li>)}</ol>
      </section>
    </div>
  </main><Footer /></>;
}
