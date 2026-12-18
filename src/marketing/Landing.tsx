'use client';

import { Nav } from './components/Nav';
import { Footer } from './components/Footer';
import { Hero } from './sections/Hero';
import { Problem } from './sections/Problem';
import { Solution } from './sections/Solution';
import { Capabilities } from './sections/Capabilities';
import { HowItWorks } from './sections/HowItWorks';
import { Audiences } from './sections/Audiences';
import { Difference } from './sections/Difference';
import { FinalCta } from './sections/FinalCta';
import { setupGsap } from './motion/gsap';

setupGsap();

export function Landing() {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <Problem />
        <Solution />
        <Capabilities />
        <HowItWorks />
        <Audiences />
        <Difference />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
