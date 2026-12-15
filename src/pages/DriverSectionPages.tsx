import { AppPage } from '../types/ridemitra';
import { DriverDashboard, DriverTab } from './DriverDashboard';

interface DriverSectionPageProps {
  onNavigate: (page: AppPage) => void;
  onTabChange?: (tab: DriverTab) => void;
}

export function DriverEarningsPage({ onNavigate, onTabChange }: DriverSectionPageProps) {
  return <DriverDashboard requestedTab="earnings" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function DriverWalletPage({ onNavigate, onTabChange }: DriverSectionPageProps) {
  return <DriverDashboard requestedTab="wallet" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function DriverTripwisePage({ onNavigate, onTabChange }: DriverSectionPageProps) {
  return <DriverDashboard requestedTab="tripwise" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function DriverRidesPage({ onNavigate, onTabChange }: DriverSectionPageProps) {
  return <DriverDashboard requestedTab="rides" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function DriverDocumentsPage({ onNavigate, onTabChange }: DriverSectionPageProps) {
  return <DriverDashboard requestedTab="documents" onNavigate={onNavigate} onTabChange={onTabChange} />;
}
