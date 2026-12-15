import { AppPage } from '../types/ridemitra';
import { PassengerDashboard, PassengerTab } from './PassengerDashboard';

interface PassengerSectionPageProps {
  onNavigate: (page: AppPage) => void;
  onTabChange?: (tab: PassengerTab) => void;
}

export function PassengerUpcomingPage({ onNavigate, onTabChange }: PassengerSectionPageProps) {
  return <PassengerDashboard requestedTab="upcoming" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function PassengerPaymentsPage({ onNavigate, onTabChange }: PassengerSectionPageProps) {
  return <PassengerDashboard requestedTab="payments" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function PassengerHistoryPage({ onNavigate, onTabChange }: PassengerSectionPageProps) {
  return <PassengerDashboard requestedTab="history" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function PassengerProfilePage({ onNavigate, onTabChange }: PassengerSectionPageProps) {
  return <PassengerDashboard requestedTab="profile" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function PassengerSupportPage({ onNavigate, onTabChange }: PassengerSectionPageProps) {
  return <PassengerDashboard requestedTab="support" onNavigate={onNavigate} onTabChange={onTabChange} />;
}
