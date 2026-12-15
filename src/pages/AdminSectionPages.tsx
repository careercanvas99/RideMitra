import { AppPage } from '../types/ridemitra';
import { AdminDashboard, AdminTab } from './AdminDashboard';

interface AdminSectionPageProps {
  onNavigate: (page: AppPage) => void;
  onTabChange?: (tab: AdminTab) => void;
}

export function AdminOverviewPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="dashboard" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminTeamRolesPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="team-roles" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminTripwisePaymentsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="tripwise-payments" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminVerificationsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="verifications" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminRefundsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="refunds" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminCommissionsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="commissions" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminUpiSettingsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="upi-settings" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminDriversPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="drivers" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminRidesPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="rides" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminBookingsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="bookings" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminReportsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="reports" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminUsersPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="users" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminPassengersPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="passengers" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminReviewsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="reviews" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminSosSafetyPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="sos-safety" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminTicketsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="tickets" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminNotificationsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="notifications" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminSettingsPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="settings" onNavigate={onNavigate} onTabChange={onTabChange} />;
}

export function AdminAuditPage({ onNavigate, onTabChange }: AdminSectionPageProps) {
  return <AdminDashboard requestedTab="audit" onNavigate={onNavigate} onTabChange={onTabChange} />;
}
