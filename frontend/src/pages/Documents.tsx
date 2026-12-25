/** The place for documents, which come later. Contract: "Page /documents" in docs/decisions/0021-applications-and-deadlines.md */
import { useState } from 'react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { useCopy } from '@/i18n';
import '@/components/applications/applications.css';

export default function Documents() {
  const t = useCopy().documents;
  const [isAsked, setIsAsked] = useState(false);
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <Navbar />
      <main className="applications flex-1 w-full">
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
        {/* It takes no file. */}
        <section className="applications-box" aria-labelledby="document-review">
          <h2 id="document-review">{t.review}</h2>
          <button type="button" className="applications-button" onClick={() => setIsAsked(true)}>{t.upload}</button>
          <p role="status">{isAsked && t.notAvailable}</p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
