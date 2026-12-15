import { AppPage } from '../types/ridemitra';
import { HowItWorksPage } from './HowItWorksPage';
import { SafetyPage } from './SafetyPage';
import { AboutPage } from './AboutPage';
import { ContactPage } from './ContactPage';
import { TermsPage } from './TermsPage';
import { PrivacyPage } from './PrivacyPage';
import { RefundPolicyPage } from './RefundPolicyPage';

export {
  HowItWorksPage,
  SafetyPage,
  AboutPage,
  ContactPage,
  TermsPage,
  PrivacyPage,
  RefundPolicyPage,
};

export function InfoPage({ page, onNavigate }: { page: AppPage; onNavigate?: (p: AppPage) => void }) {
  if (page === 'how-it-works') return <HowItWorksPage onNavigate={onNavigate} />;
  if (page === 'safety') return <SafetyPage onNavigate={onNavigate} />;
  if (page === 'about') return <AboutPage onNavigate={onNavigate} />;
  if (page === 'contact') return <ContactPage onNavigate={onNavigate} />;
  if (page === 'terms') return <TermsPage onNavigate={onNavigate} />;
  if (page === 'privacy') return <PrivacyPage onNavigate={onNavigate} />;
  return <RefundPolicyPage onNavigate={onNavigate} />;
}
