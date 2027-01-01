import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Car,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  IndianRupee,
  KeyRound,
  Landmark,
  LifeBuoy,
  Mail,
  Menu,
  Percent,
  QrCode,
  RotateCcw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { calculateTripCommission, CommissionType, formatINR } from '../lib/commission';
import {
  AdminCommissionPayoutItem,
  AdminCommissionPayoutSummary,
  AppPage,
  CashfreeSettlementItem,
  DriverPayoutItem,
  PayoutGatewayConfigMeta,
  RefundItem,
  SosAlertItem,
  TripwisePaymentsResponse,
} from '../types/ridemitra';
import { TripwisePaymentsView, formatCashfreeStatusLabel } from '../components/TripwisePaymentsView';
import { TeamRolesPanel } from '../components/TeamRolesPanel';
import { LocationInput } from '../components/LocationInput';

export type AdminTab =
  | 'dashboard'
  | 'team-roles'
  | 'tripwise-payments'
  | 'verifications'
  | 'refunds'
  | 'commissions'
  | 'upi-settings'
  | 'drivers'
  | 'rides'
  | 'bookings'
  | 'reports'
  | 'users'
  | 'passengers'
  | 'reviews'
  | 'sos-safety'
  | 'tickets'
  | 'notifications'
  | 'settings'
  | 'audit';

interface AdminOverview {
  scope: string;
  stats: {
    totalUsers: number;
    activeDrivers: number;
    restrictedDrivers: number;
    pendingVerificationCount: number;
    pendingDrivers: number;
    totalPassengers: number;
    totalRides: number;
    completedTrips: number;
    cancelledTrips: number;
    totalBookingValuePaise: number;
    totalAdminCommissionPaise: number;
    collectedCommissionPaise: number;
    pendingCommissionPaise: number;
    openSupportTickets: number;
    liveCommissionPaise: number;
    demoCommissionPaise: number;
  };
  charts: {
    daily: Array<{ label: string; grossPaise: number; commissionPaise: number }>;
    weekly: Array<{ label: string; grossPaise: number; commissionPaise: number }>;
    monthly: Array<{ label: string; grossPaise: number; commissionPaise: number }>;
  };
}

interface CommissionManagementData {
  summary: {
    totalGeneratedPaise: number;
    totalCollectedPaise: number;
    totalPendingPaise: number;
    cashPaidRidesCount: number;
    pendingVerificationCount: number;
    activeDriversCount: number;
    pendingCommissionDriversCount: number;
    restrictedDriversCount: number;
  };
  drivers: Array<{
    id: string;
    profileId: string;
    fullName: string;
    email: string;
    phone: string;
    city: string;
    licenseNumber: string;
    licenseStatus: string;
    totalTrips: number;
    accountStatus: string;
    unpaidCompletedRidesCount: number;
    pendingCommissionPaise: number;
    paidCommissionPaise: number;
    restrictionReason?: string | null;
    lastPaymentVerifiedAt?: string | null;
    isDemo: boolean;
  }>;
  settlements: Array<{
    id: string;
    driverProfileId: string;
    driverName: string;
    driverPhone: string;
    driverEmail: string;
    driverAccountStatus: string;
    amountPaise: number;
    utrNumber: string;
    screenshotDataUrl: string;
    rideCount: number;
    status: string;
    adminNotes?: string | null;
    createdAt: string;
    reviewedAt?: string | null;
  }>;
  ledger: Array<{
    id: string;
    rideId: string;
    bookingId: string;
    originCity: string;
    destinationCity: string;
    driverName: string;
    driverPhone: string;
    paymentMethod: string;
    bookingPaymentStatus: string;
    commissionableAmountPaise: number;
    driverNetPaise: number;
    adminCommissionPaise: number;
    status: string;
    paymentReference?: string | null;
    isDemo: boolean;
    createdAt: string;
  }>;
  cashRides: Array<{
    id: string;
    rideId: string;
    originCity: string;
    destinationCity: string;
    driverName: string;
    totalPayablePaise: number;
    adminCommissionPaise: number;
    driverNetPaise: number;
    bookingStatus: string;
    paymentStatus: string;
    createdAt: string;
  }>;
}

export function AdminDashboard({
  onNavigate,
  requestedTab,
  onTabChange,
}: {
  onNavigate: (page: AppPage) => void;
  requestedTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
}) {
  const { profile, roles, adminUser, authFetch, showToast, systemStatus, refreshSystemStatus } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>(requestedTab || 'dashboard');
  const selectTab = (nextTab: AdminTab) => {
    setActiveTab(nextTab);
    onTabChange?.(nextTab);
  };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const scope = 'live' as const;
  const [chartPeriod, setChartPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [commMgmt, setCommMgmt] = useState<CommissionManagementData | null>(null);
  const [tripwiseData, setTripwiseData] = useState<TripwisePaymentsResponse | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [teamRolesList, setTeamRolesList] = useState<Array<{ id: string; name: string; slug: string; isActive: boolean }>>([]);
  const [updatingUserGovId, setUpdatingUserGovId] = useState<string | null>(null);
  const [rides, setRides] = useState<any[]>([]);
  const [bookings, setBookings] = useState<any[]>([]);
  const [commSettings, setCommSettings] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [driverPayouts, setDriverPayouts] = useState<DriverPayoutItem[]>([]);
  const [adminCommPayouts, setAdminCommPayouts] = useState<AdminCommissionPayoutItem[]>([]);
  const [adminCommSummary, setAdminCommSummary] = useState<AdminCommissionPayoutSummary | null>(null);
  const [adminPayoutMethod, setAdminPayoutMethod] = useState<'neft' | 'upi'>('neft');
  const [adminPayoutAmountInr, setAdminPayoutAmountInr] = useState('');
  const [adminPayoutHolder, setAdminPayoutHolder] = useState('');
  const [adminPayoutBankName, setAdminPayoutBankName] = useState('');
  const [adminPayoutAccNumber, setAdminPayoutAccNumber] = useState('');
  const [adminPayoutIfsc, setAdminPayoutIfsc] = useState('');
  const [adminPayoutUpiId, setAdminPayoutUpiId] = useState('');
  const [adminPayoutNotes, setAdminPayoutNotes] = useState('');
  const [adminPayoutCustomRef, setAdminPayoutCustomRef] = useState('');
  const [adminPayoutSaveDefault, setAdminPayoutSaveDefault] = useState(true);
  const [sendingAdminPayout, setSendingAdminPayout] = useState(false);
  const [cfSettlements, setCfSettlements] = useState<CashfreeSettlementItem[]>([]);
  const [loadingCfSettlements, setLoadingCfSettlements] = useState(false);
  const [editingPayoutRefId, setEditingPayoutRefId] = useState<string | null>(null);
  const [payoutRefDraft, setPayoutRefDraft] = useState('');
  const [savingPayoutRefId, setSavingPayoutRefId] = useState<string | null>(null);
  const [gatewayConfig, setGatewayConfig] = useState<{
    provider: string;
    displayName?: string;
    configured: boolean;
    environment: string;
    apiVersion: string;
    appIdMasked: string;
    secretKeyMasked: string;
    isActive: boolean;
    source: string;
  } | null>(null);
  const [payoutGatewayConfig, setPayoutGatewayConfig] = useState<PayoutGatewayConfigMeta | null>(null);
  const [payoutClientIdInput, setPayoutClientIdInput] = useState('');
  const [payoutSecretKeyInput, setPayoutSecretKeyInput] = useState('');
  const [payoutEnvInput, setPayoutEnvInput] = useState<'production' | 'sandbox'>('production');
  const [savingPayoutGateway, setSavingPayoutGateway] = useState(false);
  const [testingPayoutGateway, setTestingPayoutGateway] = useState(false);
  const [payoutTestResult, setPayoutTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [adminPayoutError, setAdminPayoutError] = useState('');
  const [driverPayoutError, setDriverPayoutError] = useState('');
  const [gatewayDisplayName, setGatewayDisplayName] = useState('Online Payment');
  const [savingGatewayName, setSavingGatewayName] = useState(false);
  const gwName = gatewayConfig?.displayName || systemStatus.paymentGatewayName || 'Online Payment';
  const [runningEod, setRunningEod] = useState(false);
  const [releasingPayoutId, setReleasingPayoutId] = useState<string | null>(null);
  const [docVerifications, setDocVerifications] = useState<any[]>([]);
  const [sosAlerts, setSosAlerts] = useState<SosAlertItem[]>([]);
  const [refundList, setRefundList] = useState<RefundItem[]>([]);
  const [verifyingDocId, setVerifyingDocId] = useState<string | null>(null);
  const [updatingSosId, setUpdatingSosId] = useState<string | null>(null);
  const [processingRefundId, setProcessingRefundId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters for Tripwise Cashfree Payments
  const [tripwiseSearch, setTripwiseSearch] = useState('');
  const [tripwiseStatusFilter, setTripwiseStatusFilter] = useState('all');

  // Filters for Commission & Settlement Console
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Platform UPI & Bank Settings
  const [upiId, setUpiId] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');
  const [savingUpi, setSavingUpi] = useState(false);

  // Settlement inspection / review modal
  const [inspectSettlement, setInspectSettlement] = useState<
    CommissionManagementData['settlements'][number] | null
  >(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Driver ledger modal
  const [driverLedgerModal, setDriverLedgerModal] = useState<{
    driver: any;
    commissions: any[];
    settlements: any[];
  } | null>(null);

  // Manual Commission Ledger Status Override modal
  const [ledgerOverrideItem, setLedgerOverrideItem] = useState<
    CommissionManagementData['ledger'][number] | null
  >(null);
  const [ledgerNewStatus, setLedgerNewStatus] = useState<'pending' | 'paid' | 'reversed'>('paid');
  const [ledgerRefInput, setLedgerRefInput] = useState('');
  const [ledgerReason, setLedgerReason] = useState('');

  // Instant Commission Calculator State (10% default)
  const [calcTripInr, setCalcTripInr] = useState(1000);
  const [calcType, setCalcType] = useState<CommissionType>('percentage');
  const [calcFixedInr, setCalcFixedInr] = useState(50);
  const [calcPercent, setCalcPercent] = useState(10);
  const [calcMinInr, setCalcMinInr] = useState(0);
  const [calcMaxInr, setCalcMaxInr] = useState(0);

  // New Commission Rule Form State
  const [ruleName, setRuleName] = useState('');
  const [ruleType, setRuleType] = useState<CommissionType>('percentage');
  const [ruleFixedInr, setRuleFixedInr] = useState(50);
  const [rulePercent, setRulePercent] = useState(10);
  const [ruleMinInr, setRuleMinInr] = useState(0);
  const [ruleMaxInr, setRuleMaxInr] = useState(0);
  const [ruleDefault, setRuleDefault] = useState(true);

  // Ride Commission Override Modal State
  const [overrideRide, setOverrideRide] = useState<any | null>(null);
  const [ovType, setOvType] = useState<'none' | 'fixed' | 'percentage'>('percentage');
  const [ovFixedInr, setOvFixedInr] = useState(50);
  const [ovPct, setOvPct] = useState(10);

  // Broadcast notification & email update
  const [bcTitle, setBcTitle] = useState('');
  const [bcBody, setBcBody] = useState('');
  const [bcSendEmail, setBcSendEmail] = useState(true);
  const [sendingBroadcast, setSendingBroadcast] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState<{
    sentCount: number;
    totalEmailRecipients: number;
    emailedCount: number;
    emailFailedCount: number;
    mailConfigured: boolean;
    fromAddress: string;
  } | null>(null);
  const [emailStatus, setEmailStatus] = useState<{
    domain: string;
    adminEmail: string;
    infoEmail?: string;
    fromAddress: string;
    supportFromAddress?: string;
    replyTo?: string;
    provider: string;
    configured: boolean;
    source?: 'database' | 'env' | 'none';
    smtpHost?: string;
    smtpPort?: number;
    smtpSecure?: boolean;
    smtpUserMasked?: string;
    supportSmtpHost?: string;
    supportSmtpPort?: number;
    supportSmtpSecure?: boolean;
    supportSmtpUserMasked?: string;
    hasSmtpPass?: boolean;
    hasSupportPass?: boolean;
    hasResendKey?: boolean;
    adminMailboxConfigured?: boolean;
    supportMailboxConfigured?: boolean;
  } | null>(null);
  const [testEmailTo, setTestEmailTo] = useState('info@ridemitra.live');
  const [testMailbox, setTestMailbox] = useState<'info' | 'admin'>('info');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  // Domain SMTP Configuration Form:
  // 1) admin@ridemitra.live -> GoDaddy Email & Office (smtpout.secureserver.net:465 SSL)
  // 2) info@ridemitra.live  -> Google Workspace (smtp.gmail.com:465 SSL)
  const [smtpHostInput, setSmtpHostInput] = useState('smtpout.secureserver.net');
  const [smtpPortInput, setSmtpPortInput] = useState('465');
  const [smtpSecureInput, setSmtpSecureInput] = useState(true);
  const [smtpUserInput, setSmtpUserInput] = useState('admin@ridemitra.live');
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [supportSmtpHostInput, setSupportSmtpHostInput] = useState('smtp.gmail.com');
  const [supportSmtpPortInput, setSupportSmtpPortInput] = useState('465');
  const [supportSmtpSecureInput, setSupportSmtpSecureInput] = useState(true);
  const [supportSmtpUserInput, setSupportSmtpUserInput] = useState('info@ridemitra.live');
  const [supportSmtpPassInput, setSupportSmtpPassInput] = useState('');
  const [savingEmailConfig, setSavingEmailConfig] = useState(false);
  const [emailConfigFeedback, setEmailConfigFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Support Tickets Filter State
  const [ticketStatusFilter, setTicketStatusFilter] = useState('all');
  const [ticketCategoryFilter, setTicketCategoryFilter] = useState('all');
  const [ticketSearch, setTicketSearch] = useState('');

  // Tab search & filters for Users, Drivers, Rides, Bookings
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [driverSearch, setDriverSearch] = useState('');
  const [driverStatusFilter, setDriverStatusFilter] = useState('all');
  const [rideSearch, setRideSearch] = useState('');
  const [rideStatusFilter, setRideStatusFilter] = useState('all');
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState('all');

  // View / Edit / Delete Modals State
  const [viewUserDetail, setViewUserDetail] = useState<any | null>(null);
  const [editUserModal, setEditUserModal] = useState<any | null>(null);
  const [savingUser, setSavingUser] = useState(false);

  const [editDriverModal, setEditDriverModal] = useState<any | null>(null);
  const [savingDriver, setSavingDriver] = useState(false);

  const [viewRideDetail, setViewRideDetail] = useState<any | null>(null);
  const [editRideModal, setEditRideModal] = useState<any | null>(null);
  const [savingRide, setSavingRide] = useState(false);

  const [viewBookingDetail, setViewBookingDetail] = useState<any | null>(null);
  const [editBookingModal, setEditBookingModal] = useState<any | null>(null);
  const [savingBooking, setSavingBooking] = useState(false);

  const [editRuleModal, setEditRuleModal] = useState<any | null>(null);
  const [editReviewModal, setEditReviewModal] = useState<any | null>(null);
  const [editTicketModal, setEditTicketModal] = useState<any | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    message: string;
    endpoint: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isSuperAdmin = roles.includes('super_admin');
  const isFullAdmin =
    isSuperAdmin ||
    adminUser?.role === 'super_admin' ||
    Boolean(adminUser?.permissions?.includes('all'));
  const hasAdminAccess = Boolean(adminUser) || (Boolean(profile) && isSuperAdmin);

  const hasPerm = useCallback(
    (perm: string) => {
      if (isFullAdmin) return true;
      return Boolean(adminUser?.permissions?.includes(perm));
    },
    [adminUser, isFullAdmin]
  );

  const calcResult = useMemo(() => {
    return calculateTripCommission(Math.round(calcTripInr * 100), {
      commissionType: calcType,
      fixedAmountPaise: Math.round(calcFixedInr * 100),
      percentageBps: Math.round(calcPercent * 100),
      minCommissionPaise: calcType === 'percentage' ? Math.round(calcMinInr * 100) : 0,
      maxCommissionPaise: calcType === 'percentage' ? Math.round(calcMaxInr * 100) : 0,
    });
  }, [calcTripInr, calcType, calcFixedInr, calcPercent, calcMinInr, calcMaxInr]);

  const loadAll = useCallback(async () => {
    if (!hasAdminAccess) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        scope,
        q: searchQuery.trim(),
        paymentStatus: statusFilter,
        fromDate,
        toDate,
      }).toString();

      const tripwiseQs = new URLSearchParams({
        role: 'admin',
        scope,
        status: tripwiseStatusFilter,
        q: tripwiseSearch.trim(),
      }).toString();

      const safeFetch = (allowed: boolean, url: string) =>
        allowed ? authFetch(url) : Promise.resolve(null);

      const [ovRes, cmRes, twRes, paySetRes, uRes, rRes, bRes, cRes, revRes, tRes, aRes, emRes, txRes, gwRes, payoutGwRes, docVerRes, sosRes, refRes, admPayRes, cfSettleRes] =
        await Promise.all([
          safeFetch(hasPerm('dashboard'), `/api/admin/overview?scope=${scope}`),
          safeFetch(
            hasPerm('commissions') || hasPerm('payment_verification') || hasPerm('reports'),
            `/api/admin/commission-management?${qs}`
          ),
          safeFetch(hasPerm('tripwise_payments'), `/api/payments/tripwise?${tripwiseQs}`),
          safeFetch(hasPerm('upi_settings'), '/api/admin/payment-settings'),
          safeFetch(hasPerm('users') || hasPerm('drivers') || hasPerm('passengers'), '/api/admin/users'),
          safeFetch(hasPerm('rides'), '/api/admin/rides'),
          safeFetch(hasPerm('bookings'), '/api/admin/bookings'),
          safeFetch(hasPerm('commissions'), '/api/admin/commissions'),
          safeFetch(hasPerm('reviews'), '/api/admin/reviews'),
          safeFetch(hasPerm('tickets'), '/api/admin/support-tickets'),
          safeFetch(hasPerm('audit'), '/api/admin/audit-logs'),
          safeFetch(hasPerm('notifications') || hasPerm('settings'), '/api/admin/email-status'),
          safeFetch(hasPerm('commissions') || hasPerm('reports'), '/api/admin/transactions'),
          safeFetch(hasPerm('upi_settings') || hasPerm('settings'), '/api/admin/gateway-config'),
          safeFetch(hasPerm('upi_settings') || hasPerm('commissions') || hasPerm('settings'), '/api/admin/payout-gateway-config'),
          safeFetch(hasPerm('drivers'), '/api/admin/verifications'),
          safeFetch(hasPerm('tickets'), '/api/admin/sos'),
          safeFetch(hasPerm('payment_verification') || hasPerm('commissions'), '/api/admin/refunds'),
          safeFetch(hasPerm('commissions') || hasPerm('upi_settings'), '/api/admin/commission-payouts'),
          safeFetch(hasPerm('commissions') || hasPerm('upi_settings'), '/api/admin/cashfree-settlements'),
        ]);

      if (ovRes?.ok) setOverview(await ovRes.json());
      if (cmRes?.ok) setCommMgmt(await cmRes.json());
      if (twRes?.ok) setTripwiseData(await twRes.json());
      if (paySetRes?.ok) {
        const ps = (await paySetRes.json()).settings;
        if (ps) {
          setUpiId(ps.upiId || '');
          setAccountHolderName(ps.accountHolderName || '');
          setBankName(ps.bankName || '');
          setBankAccountNumber(ps.bankAccountNumber || '');
          setBankIfsc(ps.bankIfsc || '');
          setPaymentInstructions(ps.paymentInstructions || '');
          setQrPreviewUrl(ps.qrCodeDataUrl || '');
        }
      }
      if (uRes?.ok) {
        const ud = await uRes.json();
        setUsers(ud.users || []);
        setTeamRolesList(Array.isArray(ud.teamRoles) ? ud.teamRoles : []);
      }
      if (rRes?.ok) setRides((await rRes.json()).rides || []);
      if (bRes?.ok) setBookings((await bRes.json()).bookings || []);
      if (cRes?.ok) setCommSettings((await cRes.json()).settings || []);
      if (revRes?.ok) setReviews((await revRes.json()).reviews || []);
      if (tRes?.ok) setTickets((await tRes.json()).tickets || []);
      if (aRes?.ok) setAuditLogs((await aRes.json()).logs || []);
      if (emRes?.ok) {
        const emData = await emRes.json();
        setEmailStatus(emData);
        if (emData.smtpHost) {
          setSmtpHostInput(emData.smtpHost);
        }
        if (emData.smtpPort) {
          setSmtpPortInput(String(emData.smtpPort));
          setSmtpSecureInput(Boolean(emData.smtpSecure));
        }
        if (emData.supportSmtpHost) {
          setSupportSmtpHostInput(emData.supportSmtpHost);
        }
        if (emData.supportSmtpPort) {
          setSupportSmtpPortInput(String(emData.supportSmtpPort));
          setSupportSmtpSecureInput(Boolean(emData.supportSmtpSecure));
        }
      }
      if (txRes?.ok) {
        const txJson = await txRes.json();
        setDriverPayouts(Array.isArray(txJson.payouts) ? txJson.payouts : []);
      }
      if (admPayRes?.ok) {
        const apJson = await admPayRes.json();
        setAdminCommPayouts(Array.isArray(apJson.payouts) ? apJson.payouts : []);
        setAdminCommSummary(apJson.summary || null);
        if (apJson.payoutGateway) {
          setPayoutGatewayConfig((prev) => prev || apJson.payoutGateway);
        }
        if (apJson.defaultDestination) {
          setAdminPayoutHolder((prev) => prev || apJson.defaultDestination.beneficiaryName || '');
          setAdminPayoutBankName((prev) => prev || apJson.defaultDestination.bankName || '');
          setAdminPayoutAccNumber((prev) => prev || apJson.defaultDestination.bankAccountNumber || '');
          setAdminPayoutIfsc((prev) => prev || apJson.defaultDestination.bankIfsc || '');
          setAdminPayoutUpiId((prev) => prev || apJson.defaultDestination.upiId || '');
        }
        if (apJson.summary?.availableToTransferPaise > 0) {
          setAdminPayoutAmountInr((prev) =>
            prev || (apJson.summary.availableToTransferPaise / 100).toFixed(2)
          );
        }
      }
      if (gwRes?.ok) {
        const gwJson = await gwRes.json();
        setGatewayConfig(gwJson.config || null);
        if (gwJson.config?.displayName) {
          setGatewayDisplayName(gwJson.config.displayName);
        }
      }
      if (payoutGwRes?.ok) {
        const pgwJson = await payoutGwRes.json();
        if (pgwJson.config) {
          setPayoutGatewayConfig(pgwJson.config);
          setPayoutEnvInput(pgwJson.config.environment === 'sandbox' ? 'sandbox' : 'production');
          // Show saved (masked) keys from database; server keeps the real
          // secret when a masked/blank value is submitted again.
          setPayoutClientIdInput((prev) =>
            prev && !prev.includes('****') ? prev : pgwJson.config.clientIdMasked || ''
          );
          setPayoutSecretKeyInput((prev) =>
            prev && !prev.includes('****') ? prev : pgwJson.config.secretKeyMasked || ''
          );
        }
      }
      if (docVerRes?.ok) {
        setDocVerifications((await docVerRes.json()).documents || []);
      }
      if (sosRes?.ok) {
        setSosAlerts((await sosRes.json()).alerts || []);
      }
      if (refRes?.ok) {
        setRefundList((await refRes.json()).refunds || []);
      }
      if (cfSettleRes?.ok) {
        const csJson = await cfSettleRes.json();
        setCfSettlements(Array.isArray(csJson.settlements) ? csJson.settlements : []);
      }
    } catch (err) {
      console.error('Admin load error:', err);
    } finally {
      setLoading(false);
    }
  }, [authFetch, fromDate, hasAdminAccess, hasPerm, scope, searchQuery, statusFilter, toDate, tripwiseSearch, tripwiseStatusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  if (!hasAdminAccess) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4">
          <ShieldCheck className="w-10 h-10 text-[#14213D] mx-auto" />
          <h1 className="text-xl font-bold text-[#14213D]">Administrator Access Restricted</h1>
          <p className="text-sm text-slate-600">
            Admin permissions are strictly restricted to authorized RideMitra administrators.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="px-5 py-2.5 rounded-xl border border-slate-200 text-[#14213D] text-sm font-semibold cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pendingSettlementsCount = (commMgmt?.settlements || []).filter(
    (s) => s.status === 'payment_verification'
  ).length;
  const pendingDocsCount = docVerifications.filter((d) => d.verificationStatus === 'pending').length;
  const activeSosCount = sosAlerts.filter((a) => a.status !== 'resolved').length;
  const pendingRefundsCount = refundList.filter((r) => r.status === 'pending').length;

  const allSidebarItems: Array<{
    id: AdminTab;
    label: string;
    group: string;
    permission: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'dashboard', label: 'Overview & Analytics', group: 'Overview', permission: 'dashboard', icon: BarChart3 },
    { id: 'team-roles', label: 'Team Roles & Staff', group: 'Compliance & Access', permission: 'team_roles', icon: KeyRound },
    {
      id: 'drivers',
      label: pendingDocsCount > 0 ? `Drivers & Docs (${pendingDocsCount})` : 'Drivers & Verification',
      group: 'Operations',
      permission: 'drivers',
      icon: UserCheck,
    },
    { id: 'rides', label: 'Ride Management', group: 'Operations', permission: 'rides', icon: Car },
    { id: 'bookings', label: `Bookings & ${gwName}`, group: 'Operations', permission: 'bookings', icon: ClipboardList },
    { id: 'passengers', label: 'Passengers', group: 'Operations', permission: 'passengers', icon: Users },
    { id: 'tripwise-payments', label: 'Tripwise Payments', group: 'Finance', permission: 'tripwise_payments', icon: IndianRupee },
    {
      id: 'verifications',
      label: pendingSettlementsCount > 0 ? `Payment Verification (${pendingSettlementsCount})` : 'Payment Verification',
      group: 'Finance',
      permission: 'payment_verification',
      icon: CheckCircle2,
    },
    {
      id: 'refunds',
      label: pendingRefundsCount > 0 ? `Refunds (${pendingRefundsCount})` : 'Refunds & Cancellations',
      group: 'Finance',
      permission: 'payment_verification',
      icon: RotateCcw,
    },
    { id: 'commissions', label: 'Commission & Wallet', group: 'Finance', permission: 'commissions', icon: Wallet },
    { id: 'upi-settings', label: 'Platform UPI & QR', group: 'Finance', permission: 'upi_settings', icon: QrCode },
    { id: 'reports', label: 'Revenue Reports', group: 'Finance', permission: 'reports', icon: FileText },
    { id: 'users', label: 'Users & Profiles', group: 'Community & Security', permission: 'users', icon: UserCog },
    { id: 'reviews', label: 'Reviews Moderation', group: 'Community & Security', permission: 'reviews', icon: Star },
    {
      id: 'sos-safety',
      label: activeSosCount > 0 ? `SOS Alerts (${activeSosCount})` : 'SOS & Safety Alerts',
      group: 'Community & Security',
      permission: 'tickets',
      icon: ShieldAlert,
    },
    { id: 'tickets', label: 'Support Tickets', group: 'Community & Security', permission: 'tickets', icon: LifeBuoy },
    { id: 'notifications', label: 'Notifications', group: 'Community & Security', permission: 'notifications', icon: Bell },
    { id: 'settings', label: 'System Safeguards', group: 'Community & Security', permission: 'settings', icon: Settings },
    { id: 'audit', label: 'Audit Logs', group: 'Community & Security', permission: 'audit', icon: Activity },
  ];

  const sidebarItems = allSidebarItems.filter((item) => hasPerm(item.permission));
  const effectiveActiveTab = sidebarItems.some((i) => i.id === activeTab)
    ? activeTab
    : sidebarItems[0]?.id || 'dashboard';
  const sidebarGroups = Array.from(new Set(sidebarItems.map((i) => i.group)));

  const handleReviewSettlement = async (settlementId: string, action: 'approve' | 'reject') => {
    setReviewingId(settlementId);
    try {
      const res = await authFetch(`/api/admin/settlements/${settlementId}/review`, {
        method: 'POST',
        body: JSON.stringify({ action, adminNotes: reviewNotes.trim() }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Could not process settlement review.', 'error');
        return;
      }
      showToast(
        action === 'approve'
          ? 'UPI payment verified! Commission cleared & driver access restored.'
          : 'Settlement proof rejected. Driver remains notified to resubmit valid proof.',
        'success'
      );
      setInspectSettlement(null);
      setReviewNotes('');
      await loadAll();
    } catch {
      showToast('Network error reviewing settlement.', 'error');
    } finally {
      setReviewingId(null);
    }
  };

  const handleDriverAccess = async (driverProfileId: string, action: 'restrict' | 'restore') => {
    const res = await authFetch(`/api/admin/drivers/${driverProfileId}/access`, {
      method: 'POST',
      body: JSON.stringify({
        action,
        reason:
          action === 'restrict'
            ? 'Suspended from Admin Commission Console'
            : 'Restored from Admin Commission Console',
      }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(
        action === 'restrict' ? 'Driver temporarily restricted.' : 'Driver eligibility restored.',
        'success'
      );
      await loadAll();
    } else {
      showToast(d.error || 'Failed to update driver access.', 'error');
    }
  };

  const handleOpenDriverLedger = async (driverProfileId: string) => {
    const res = await authFetch(`/api/admin/drivers/${driverProfileId}/ledger`);
    if (res.ok) {
      setDriverLedgerModal(await res.json());
    } else {
      showToast('Could not load driver commission ledger.', 'error');
    }
  };

  const handleSaveLedgerOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerOverrideItem) return;
    const res = await authFetch(`/api/admin/commissions/ledger/${ledgerOverrideItem.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: ledgerNewStatus,
        paymentReference: ledgerRefInput.trim(),
        reason: ledgerReason.trim(),
      }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast('Commission ledger status updated with audit log.', 'success');
      setLedgerOverrideItem(null);
      setLedgerReason('');
      setLedgerRefInput('');
      await loadAll();
    } else {
      showToast(d.error || 'Failed to update ledger status.', 'error');
    }
  };

  const handleSavePlatformUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUpi(true);
    try {
      const res = await authFetch('/api/admin/payment-settings', {
        method: 'PUT',
        body: JSON.stringify({
          upiId,
          accountHolderName,
          bankName,
          bankAccountNumber,
          bankIfsc,
          paymentInstructions,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Could not save UPI settings.', 'error');
        return;
      }
      setQrPreviewUrl(d.settings.qrCodeDataUrl || '');
      showToast('Platform UPI ID, QR code & bank details updated.', 'success');
    } catch {
      showToast('Network error saving platform UPI settings.', 'error');
    } finally {
      setSavingUpi(false);
    }
  };

  const handleSaveGatewayDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = gatewayDisplayName.trim();
    if (trimmed.length < 2) {
      showToast('Payment Gateway Display Name must be at least 2 characters.', 'error');
      return;
    }
    setSavingGatewayName(true);
    try {
      const res = await authFetch('/api/admin/gateway-config', {
        method: 'PUT',
        body: JSON.stringify({ displayName: trimmed }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not update payment gateway name.', 'error');
        return;
      }
      if (d.config) {
        setGatewayConfig(d.config);
        setGatewayDisplayName(d.config.displayName || trimmed);
      }
      await refreshSystemStatus();
      showToast(`Payment gateway display name updated to "${trimmed}".`, 'success');
    } catch {
      showToast('Network error saving payment gateway display name.', 'error');
    } finally {
      setSavingGatewayName(false);
    }
  };

  const handleDownloadAdminCsv = async () => {
    const qs = new URLSearchParams({
      scope,
      q: searchQuery.trim(),
      paymentStatus: statusFilter,
      fromDate,
      toDate,
    }).toString();
    const res = await authFetch(`/api/admin/commission-management/export.csv?${qs}`);
    if (!res.ok) {
      showToast('Failed to export commission report CSV.', 'error');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ridemitra-admin-commission-report.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Excel-ready CSV report downloaded.', 'success');
  };

  const handleRefreshCashfreeSettlements = async () => {
    setLoadingCfSettlements(true);
    try {
      const res = await authFetch('/api/admin/cashfree-settlements');
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not fetch live Cashfree PG settlements.', 'error');
        return;
      }
      setCfSettlements(Array.isArray(d.settlements) ? d.settlements : []);
      showToast('Synced live Cashfree PG settlement statuses.', 'success');
    } catch {
      showToast('Network error fetching Cashfree settlements.', 'error');
    } finally {
      setLoadingCfSettlements(false);
    }
  };

  const handleSaveDriverPayoutRef = async (
    payoutId: string,
    payoutMethod: 'bank_transfer' | 'upi'
  ) => {
    const cleanRef = payoutRefDraft.trim();
    if (cleanRef.length < 3) {
      showToast('Please enter a valid Bank NEFT UTR or UPI Transaction Reference (min 3 characters).', 'error');
      return;
    }
    setSavingPayoutRefId(payoutId);
    try {
      const res = await authFetch(`/api/admin/driver-payouts/${payoutId}/reference`, {
        method: 'PATCH',
        body: JSON.stringify({ upiOrBankRef: cleanRef, payoutMethod }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Failed to save UTR reference.', 'error');
        return;
      }
      setEditingPayoutRefId(null);
      setPayoutRefDraft('');
      showToast('Driver Bank/UPI UTR reference saved.', 'success');
      await loadAll();
    } catch {
      showToast('Network error saving UTR reference.', 'error');
    } finally {
      setSavingPayoutRefId(null);
    }
  };

  const handleSavePayoutGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPayoutGateway(true);
    setPayoutTestResult(null);
    try {
      const res = await authFetch('/api/admin/payout-gateway-config', {
        method: 'PUT',
        body: JSON.stringify({
          clientId: payoutClientIdInput.trim(),
          secretKey: payoutSecretKeyInput.trim(),
          environment: payoutEnvInput,
          isActive: true,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = d.error || 'Could not verify/save Cashfree credentials.';
        setPayoutTestResult({ ok: false, message: msg });
        showToast(msg, 'error');
        return;
      }
      setPayoutClientIdInput(d.config?.clientIdMasked || '');
      setPayoutSecretKeyInput(d.config?.secretKeyMasked || '');
      if (d.config) {
        setPayoutGatewayConfig((prev) => ({
          ...(prev || {}),
          ...d.config,
          serverOutboundIp: d.config.serverOutboundIp || prev?.serverOutboundIp || '',
        }));
      }
      const mode = d.verification?.mode;
      const ipOk = d.verification?.ipWhitelisted !== false;
      const msg =
        mode === 'pg_direct'
          ? 'Cashfree App ID & Secret Key verified & saved in PG Direct Settlement Mode.'
          : ipOk
          ? 'Cashfree Payouts V2 credentials verified & saved. Automated Bank & UPI transfers are live.'
          : d.verification?.message ||
            'Cashfree Payouts V2 keys saved; whitelist your Server Outbound IP in Cashfree Dashboard.';
      setPayoutTestResult({ ok: true, message: msg });
      showToast(msg, 'success');
      await loadAll();
    } catch {
      const msg = 'Network error saving Cashfree credentials.';
      setPayoutTestResult({ ok: false, message: msg });
      showToast(msg, 'error');
    } finally {
      setSavingPayoutGateway(false);
    }
  };

  const handleTestPayoutGateway = async () => {
    setTestingPayoutGateway(true);
    setPayoutTestResult(null);
    try {
      const res = await authFetch('/api/admin/payout-gateway-config/test', {
        method: 'POST',
        body: JSON.stringify({
          clientId: payoutClientIdInput.trim() || undefined,
          secretKey: payoutSecretKeyInput.trim() || undefined,
          environment: payoutEnvInput,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (d.config) {
        setPayoutGatewayConfig((prev) => ({
          ...(prev || {}),
          ...d.config,
          serverOutboundIp: d.config.serverOutboundIp || prev?.serverOutboundIp || '',
        }));
      }
      if (!res.ok) {
        const msg = d.error || 'Cashfree connection test failed.';
        setPayoutTestResult({ ok: false, message: msg });
        showToast(msg, 'error');
        return;
      }
      const msg = d.message || 'Cashfree credentials verified.';
      setPayoutTestResult({ ok: true, message: msg });
      showToast(msg, 'success');
    } catch {
      const msg = 'Network error testing Cashfree connection.';
      setPayoutTestResult({ ok: false, message: msg });
      showToast(msg, 'error');
    } finally {
      setTestingPayoutGateway(false);
    }
  };

  const handleClearPayoutGateway = async () => {
    setTestingPayoutGateway(true);
    setPayoutTestResult(null);
    try {
      const res = await authFetch('/api/admin/payout-gateway-config', {
        method: 'DELETE',
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not clear Payouts configuration.', 'error');
        return;
      }
      if (d.config) {
        setPayoutGatewayConfig((prev) => ({
          ...(prev || {}),
          ...d.config,
          serverOutboundIp: prev?.serverOutboundIp || '',
        }));
      }
      setPayoutClientIdInput('');
      setPayoutSecretKeyInput('');
      showToast('Cleared Payouts V2 keys. PG Direct Settlement Mode remains active.', 'info');
      await loadAll();
    } catch {
      showToast('Network error clearing Payouts configuration.', 'error');
    } finally {
      setTestingPayoutGateway(false);
    }
  };

  const handleReleaseDriverPayout = async (payoutId: string, retryLiveGateway = false) => {
    setReleasingPayoutId(payoutId);
    setDriverPayoutError('');
    try {
      const res = await authFetch(`/api/admin/driver-payouts/${payoutId}/release`, {
        method: 'POST',
        body: JSON.stringify({ retryLiveGateway }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = d.error || 'Unable to release payout to driver bank/UPI.';
        setDriverPayoutError(errMsg);
        showToast(errMsg, 'error');
        await loadAll();
        return;
      }
      if (d.gatewayProvider === 'cashfree_payouts') {
        showToast('Live Cashfree Payouts transfer initiated to driver Bank/UPI!', 'success');
      } else {
        showToast(
          'Driver payout settled immediately. Use Pay UPI or Record Bank UTR if transferring directly from merchant bank.',
          'success'
        );
      }
      await loadAll();
    } catch {
      const msg = 'Network error releasing driver payout.';
      setDriverPayoutError(msg);
      showToast(msg, 'error');
    } finally {
      setReleasingPayoutId(null);
    }
  };

  const handleRunEodSweep = async () => {
    setRunningEod(true);
    setDriverPayoutError('');
    try {
      const res = await authFetch('/api/admin/driver-payouts/run-eod', {
        method: 'POST',
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = d.error || 'EOD sweep failed.';
        setDriverPayoutError(msg);
        showToast(msg, 'error');
        return;
      }
      const released = d.summary?.released ?? 0;
      const neftCount = d.summary?.neftCount ?? 0;
      const upiCount = d.summary?.upiCount ?? 0;
      const totalPaise = d.summary?.totalReleasedPaise ?? 0;
      const failedCount = d.summary?.failedCount ?? 0;
      const errors: string[] = Array.isArray(d.summary?.errors) ? d.summary.errors : [];
      const liveConfigured = Boolean(d.summary?.livePayoutGatewayConfigured);

      if (failedCount > 0) {
        setDriverPayoutError(errors[0] || `${failedCount} payout transfer(s) could not be completed.`);
      }

      if (failedCount > 0 && released === 0) {
        showToast(errors[0] || `${failedCount} payout transfer(s) failed.`, 'error');
      } else if (released > 0) {
        showToast(
          liveConfigured
            ? `Cashfree Live Sweep: ${released} payout(s) (${formatINR(totalPaise)}) sent to banks/UPI (${neftCount} NEFT, ${upiCount} UPI)${failedCount > 0 ? ` · ${failedCount} failed` : ''}.`
            : `EOD Sweep Complete: ${released} payout(s) (${formatINR(totalPaise)}) settled immediately (${neftCount} NEFT, ${upiCount} UPI).`,
          'success'
        );
      } else {
        showToast('All driver payouts are already settled — 0 pending.', 'success');
      }
      await loadAll();
    } catch {
      const msg = 'Network error running End-of-Day sweep.';
      setDriverPayoutError(msg);
      showToast(msg, 'error');
    } finally {
      setRunningEod(false);
    }
  };

  const handleSendAdminCommissionPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPayoutError('');
    const amountNum = Number(adminPayoutAmountInr);
    if (!Number.isFinite(amountNum) || amountNum < 1) {
      const msg = 'Please enter a commission payout amount of at least ₹1.00.';
      setAdminPayoutError(msg);
      showToast(msg, 'error');
      return;
    }
    setSendingAdminPayout(true);
    try {
      const res = await authFetch('/api/admin/commission-payouts/send', {
        method: 'POST',
        body: JSON.stringify({
          transferMethod: adminPayoutMethod,
          amountInr: amountNum,
          beneficiaryName: adminPayoutHolder.trim(),
          bankName: adminPayoutBankName.trim(),
          bankAccountNumber: adminPayoutAccNumber.trim(),
          bankIfsc: adminPayoutIfsc.trim().toUpperCase(),
          upiId: adminPayoutUpiId.trim(),
          notes: adminPayoutNotes.trim(),
          manualReference: adminPayoutCustomRef.trim() || undefined,
          saveAsDefault: adminPayoutSaveDefault,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = d.error || 'Failed to send admin commission payout.';
        setAdminPayoutError(msg);
        showToast(msg, 'error');
        return;
      }
      setAdminCommPayouts(Array.isArray(d.payouts) ? d.payouts : []);
      setAdminCommSummary(d.summary || null);
      setAdminPayoutNotes('');
      setAdminPayoutCustomRef('');
      const nextAvail = d.summary?.availableToTransferPaise ?? 0;
      setAdminPayoutAmountInr(nextAvail > 0 ? (nextAvail / 100).toFixed(2) : '');
      const isLiveGateway = d.payout?.gatewayProvider === 'cashfree_payouts' && Boolean(d.payout?.gatewayTransferId);
      showToast(
        isLiveGateway
          ? `₹${amountNum.toFixed(2)} transferred live via Cashfree Payouts ${adminPayoutMethod.toUpperCase()} (${d.payout?.transferReference || 'Sent'}).`
          : `₹${amountNum.toFixed(2)} commission settled via ${adminPayoutMethod.toUpperCase()} (${d.payout?.transferReference}).`,
        'success'
      );
      await loadAll();
    } catch {
      const msg = 'Network error sending admin commission payout.';
      setAdminPayoutError(msg);
      showToast(msg, 'error');
    } finally {
      setSendingAdminPayout(false);
    }
  };

  const handleVerifyDocument = async (docId: string, status: 'verified' | 'rejected') => {
    setVerifyingDocId(docId);
    try {
      const res = await authFetch(`/api/admin/vehicle-documents/${docId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast(d.error || 'Failed to update document status.', 'error');
        return;
      }
      showToast(`Document marked ${status}.`, 'success');
      await loadAll();
    } finally {
      setVerifyingDocId(null);
    }
  };

  const handleUpdateSos = async (sosId: string, status: 'acknowledged' | 'resolved', adminNotes?: string) => {
    setUpdatingSosId(sosId);
    try {
      const res = await authFetch(`/api/admin/sos/${sosId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNotes }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast(d.error || 'Failed to update SOS status.', 'error');
        return;
      }
      showToast(`SOS alert ${status}.`, 'success');
      await loadAll();
    } finally {
      setUpdatingSosId(null);
    }
  };

  const handleProcessRefund = async (refundId: string, method: 'cashfree' | 'manual') => {
    setProcessingRefundId(refundId);
    try {
      const res = await authFetch(`/api/admin/refunds/${refundId}/process`, {
        method: 'POST',
        body: JSON.stringify({ method }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Failed to process refund.', 'error');
        return;
      }
      showToast(
        method === 'cashfree'
          ? `${gwName} refund initiated & verified!`
          : 'Manual refund marked processed.',
        'success'
      );
      await loadAll();
    } finally {
      setProcessingRefundId(null);
    }
  };

  const handleDownloadRefundsCsv = () => {
    const header = ['Refund ID', 'Booking ID', 'Passenger', 'Corridor', 'Amount INR', 'Method', 'Reference', 'Status', 'Created At'];
    const lines = refundList.map((r) => [
      r.id,
      r.bookingId,
      `"${(r.passengerName || '').replace(/"/g, '""')}"`,
      `"${r.originCity || ''} -> ${r.destinationCity || ''}"`,
      (r.amountPaise / 100).toFixed(2),
      r.refundMethod,
      r.refundReference || '',
      r.status,
      r.createdAt,
    ]);
    const csv = [header.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ridemitra-refunds-report.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Refunds CSV exported.', 'success');
  };

  const handleVerifyDriver = async (driverProfileId: string, status: 'verified' | 'rejected') => {
    const res = await authFetch(`/api/admin/drivers/${driverProfileId}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      showToast(`Driver verification status updated to ${status}.`, 'success');
      loadAll();
    } else {
      showToast('Failed to update driver verification.', 'error');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/admin/commissions', {
      method: 'POST',
      body: JSON.stringify({
        name: ruleName,
        commissionType: ruleType,
        fixedInr: ruleFixedInr,
        percentage: rulePercent,
        minCommissionInr: ruleMinInr,
        maxCommissionInr: ruleMaxInr,
        setAsDefault: ruleDefault,
      }),
    });
    if (res.ok) {
      setRuleName('');
      showToast('Commission rule saved. Existing historical transactions remain unchanged.', 'success');
      loadAll();
    } else {
      const d = await res.json();
      showToast(d.error || 'Could not save rule.', 'error');
    }
  };

  const handleActivateRule = async (id: string) => {
    const res = await authFetch(`/api/admin/commissions/${id}/activate`, { method: 'PATCH' });
    if (res.ok) {
      showToast('Global default commission updated for future bookings.', 'success');
      loadAll();
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideRide) return;
    const res = await authFetch(`/api/admin/rides/${overrideRide.id}/commission-override`, {
      method: 'PATCH',
      body: JSON.stringify({
        overrideType: ovType,
        fixedInr: ovFixedInr,
        percentage: ovPct,
      }),
    });
    if (res.ok) {
      showToast('Ride commission override updated.', 'success');
      setOverrideRide(null);
      loadAll();
    } else {
      showToast('Failed to save override.', 'error');
    }
  };

  const handleUpdateTicket = async (ticketId: string, status: string) => {
    const res = await authFetch(`/api/admin/support-tickets/${ticketId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, sendEmail: true }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      if (d.emailSent) {
        showToast(`Ticket updated & resolution email sent from ${d.fromAddress || 'info@ridemitra.live'}.`, 'success');
      } else {
        showToast('Support ticket updated (in-app alert sent to user).', 'success');
      }
      loadAll();
    } else {
      showToast(d.error || 'Could not update ticket.', 'error');
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingBroadcast(true);
    setBroadcastResult(null);
    try {
      const res = await authFetch('/api/admin/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({ title: bcTitle, body: bcBody, sendEmail: bcSendEmail }),
      });
      const d = await res.json();
      if (res.ok) {
        setBcTitle('');
        setBcBody('');
        setBroadcastResult(d);
        if (bcSendEmail && d.mailConfigured) {
          showToast(
            `Broadcast sent: ${d.sentCount} in-app alerts & ${d.emailedCount} emails delivered from ${d.fromAddress}.`,
            'success'
          );
        } else {
          showToast(`In-app broadcast sent to ${d.sentCount} live user(s).`, 'success');
        }
      } else {
        showToast(d.error || 'Could not send broadcast.', 'error');
      }
    } finally {
      setSendingBroadcast(false);
    }
  };

  const handleApplyAdminPreset = (preset: 'godaddy_secureserver' | 'm365' | 'zoho_in' | 'hostinger') => {
    if (preset === 'godaddy_secureserver') {
      setSmtpHostInput('smtpout.secureserver.net');
      setSmtpPortInput('465');
      setSmtpSecureInput(true);
    } else if (preset === 'm365') {
      setSmtpHostInput('smtp.office365.com');
      setSmtpPortInput('587');
      setSmtpSecureInput(false);
    } else if (preset === 'zoho_in') {
      setSmtpHostInput('smtp.zoho.in');
      setSmtpPortInput('465');
      setSmtpSecureInput(true);
    } else if (preset === 'hostinger') {
      setSmtpHostInput('smtp.hostinger.com');
      setSmtpPortInput('465');
      setSmtpSecureInput(true);
    }
    setEmailConfigFeedback(null);
  };

  const handleSaveEmailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEmailConfig(true);
    setEmailConfigFeedback(null);
    try {
      const portNum = Number(smtpPortInput) || 465;
      const supportPortNum = Number(supportSmtpPortInput) || 465;
      const res = await authFetch('/api/admin/email-config', {
        method: 'PUT',
        body: JSON.stringify({
          provider: 'smtp',
          smtpHost: smtpHostInput.trim() || 'smtpout.secureserver.net',
          smtpPort: portNum,
          smtpSecure: smtpSecureInput || portNum === 465,
          smtpUser: smtpUserInput.trim() || 'admin@ridemitra.live',
          smtpPass: smtpPassInput.trim() || undefined,
          supportSmtpHost: supportSmtpHostInput.trim() || 'smtp.gmail.com',
          supportSmtpPort: supportPortNum,
          supportSmtpSecure: supportSmtpSecureInput || supportPortNum === 465,
          supportSmtpUser: supportSmtpUserInput.trim() || 'info@ridemitra.live',
          supportSmtpPass: supportSmtpPassInput.trim() || undefined,
          fromAddress: `RideMitra <${smtpUserInput.trim() || 'admin@ridemitra.live'}>`,
          supportFromAddress: `RideMitra Support <${supportSmtpUserInput.trim() || 'info@ridemitra.live'}>`,
          replyTo: supportSmtpUserInput.trim() || 'info@ridemitra.live',
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = d.error || 'Could not verify or save SMTP mailbox configuration.';
        setEmailConfigFeedback({ ok: false, message: msg });
        showToast(msg, 'error');
        return;
      }
      if (d.status) setEmailStatus(d.status);
      setSmtpPassInput('');
      setSupportSmtpPassInput('');
      const msg = d.message || 'SMTP mailboxes verified & connected.';
      setEmailConfigFeedback({ ok: true, message: msg });
      showToast(msg, 'success');
    } catch {
      const msg = 'Network error saving domain email settings.';
      setEmailConfigFeedback({ ok: false, message: msg });
      showToast(msg, 'error');
    } finally {
      setSavingEmailConfig(false);
    }
  };

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    try {
      const res = await authFetch('/api/admin/email-test', {
        method: 'POST',
        body: JSON.stringify({ to: testEmailTo, mailbox: testMailbox }),
      });
      const d = await res.json();
      if (res.ok) {
        showToast(`Test email sent from ${d.fromAddress} to ${d.to}.`, 'success');
      } else {
        showToast(d.error || 'Failed to send test email.', 'error');
      }
    } finally {
      setSendingTestEmail(false);
    }
  };

  // -------- Admin View / Edit / Approve / Delete Handlers --------
  const toDatetimeLocal = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const offsetMs = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
  };

  const handleOpenViewUser = async (profileId: string) => {
    const res = await authFetch(`/api/admin/users/${profileId}`);
    if (res.ok) {
      const d = await res.json();
      setViewUserDetail(d.user);
    } else {
      showToast('Could not load user details.', 'error');
    }
  };

  const handleOpenEditUser = (u: any) => {
    const primaryVeh = u.vehicles?.[0] || null;
    setEditUserModal({
      id: u.id,
      fullName: u.fullName || '',
      email: u.email || '',
      phone: u.phone || '',
      city: u.city || '',
      state: u.state || 'Telangana',
      bio: u.bio || '',
      emergencyContactName: u.emergencyContactName || '',
      emergencyContactPhone: u.emergencyContactPhone || '',
      mobileVerified: Boolean(u.mobileVerified),
      emailVerified: Boolean(u.emailVerified),
      isDemo: Boolean(u.isDemo),
      roles: Array.isArray(u.roles) ? [...u.roles] : ['passenger'],
      hasDriver: Boolean(u.driverProfile),
      licenseNumber: u.driverProfile?.licenseNumber || '',
      licenseStatus: u.driverProfile?.licenseStatus || 'pending',
      aadhaarLast4: u.driverProfile?.aadhaarLast4 || '',
      accountStatus: u.driverProfile?.accountStatus || 'active',
      restrictionReason: u.driverProfile?.restrictionReason || '',
      vehicleId: primaryVeh?.id || '',
      makeModel: primaryVeh?.makeModel || '',
      registrationNumber: primaryVeh?.registrationNumber || '',
      vehicleType: primaryVeh?.vehicleType || 'sedan',
      color: primaryVeh?.color || '',
      seatCapacity: primaryVeh?.seatCapacity || 4,
      acAvailable: primaryVeh?.acAvailable !== false,
      verificationStatus: primaryVeh?.verificationStatus || 'pending',
    });
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserModal) return;
    setSavingUser(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: editUserModal.fullName,
        phone: editUserModal.phone,
        city: editUserModal.city,
        state: editUserModal.state,
        bio: editUserModal.bio,
        emergencyContactName: editUserModal.emergencyContactName,
        emergencyContactPhone: editUserModal.emergencyContactPhone,
        mobileVerified: editUserModal.mobileVerified,
        emailVerified: editUserModal.emailVerified,
        isDemo: editUserModal.isDemo,
        roles: editUserModal.roles,
      };
      if (editUserModal.hasDriver || editUserModal.roles.includes('driver')) {
        payload.driverUpdates = {
          licenseNumber: editUserModal.licenseNumber,
          licenseStatus: editUserModal.licenseStatus,
          aadhaarLast4: editUserModal.aadhaarLast4,
          accountStatus: editUserModal.accountStatus,
          restrictionReason: editUserModal.restrictionReason,
        };
      }
      if (editUserModal.vehicleId) {
        payload.vehicleUpdates = {
          id: editUserModal.vehicleId,
          makeModel: editUserModal.makeModel,
          registrationNumber: editUserModal.registrationNumber,
          vehicleType: editUserModal.vehicleType,
          color: editUserModal.color,
          seatCapacity: Number(editUserModal.seatCapacity),
          acAvailable: editUserModal.acAvailable,
          verificationStatus: editUserModal.verificationStatus,
        };
      }
      const res = await authFetch(`/api/admin/users/${editUserModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Failed to update user.', 'error');
        return;
      }
      showToast('User details updated successfully.', 'success');
      setEditUserModal(null);
      await loadAll();
    } catch {
      showToast('Network error updating user.', 'error');
    } finally {
      setSavingUser(false);
    }
  };

  const handleAssignUserRole = async (
    targetUser: any,
    selection: { role?: string; teamRoleId?: string | null }
  ) => {
    setUpdatingUserGovId(targetUser.id);
    try {
      const res = await authFetch(`/api/admin/users/${targetUser.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify(selection),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not update user role.', 'error');
        return;
      }
      showToast(`Updated role for ${targetUser.fullName}.`, 'success');
      await loadAll();
    } catch {
      showToast('Network error updating user role.', 'error');
    } finally {
      setUpdatingUserGovId(null);
    }
  };

  const handleUpdateUserAccountStatus = async (
    targetUser: any,
    accountStatus: 'active' | 'suspended' | 'deactivated'
  ) => {
    setUpdatingUserGovId(targetUser.id);
    try {
      const res = await authFetch(`/api/admin/users/${targetUser.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          accountStatus,
          reason: `Updated from Admin Console by ${adminUser?.email || profile?.email || 'admin'}`,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(d.error || 'Could not update account status.', 'error');
        return;
      }
      showToast(`${targetUser.fullName} marked as ${accountStatus}.`, 'success');
      await loadAll();
    } catch {
      showToast('Network error updating account status.', 'error');
    } finally {
      setUpdatingUserGovId(null);
    }
  };

  const handleOpenEditDriver = (u: any) => {
    const veh = u.vehicles?.[0] || null;
    setEditDriverModal({
      driverProfileId: u.driverProfile.id,
      fullName: u.fullName || '',
      phone: u.phone || '',
      city: u.city || 'Hyderabad',
      licenseNumber: u.driverProfile.licenseNumber || '',
      licenseStatus: u.driverProfile.licenseStatus || 'pending',
      aadhaarLast4: u.driverProfile.aadhaarLast4 || '',
      accountStatus: u.driverProfile.accountStatus || 'active',
      restrictionReason: u.driverProfile.restrictionReason || '',
      instantBookDefault: Boolean(u.driverProfile.instantBookDefault),
      vehicleId: veh?.id || '',
      makeModel: veh?.makeModel || '',
      registrationNumber: veh?.registrationNumber || '',
      vehicleType: veh?.vehicleType || 'sedan',
      color: veh?.color || '',
      seatCapacity: veh?.seatCapacity || 4,
      acAvailable: veh?.acAvailable !== false,
      verificationStatus: veh?.verificationStatus || 'pending',
    });
  };

  const handleSaveDriverEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDriverModal) return;
    setSavingDriver(true);
    try {
      const res = await authFetch(`/api/admin/drivers/${editDriverModal.driverProfileId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editDriverModal.fullName,
          phone: editDriverModal.phone,
          city: editDriverModal.city,
          licenseNumber: editDriverModal.licenseNumber,
          licenseStatus: editDriverModal.licenseStatus,
          aadhaarLast4: editDriverModal.aadhaarLast4,
          accountStatus: editDriverModal.accountStatus,
          restrictionReason: editDriverModal.restrictionReason,
          instantBookDefault: editDriverModal.instantBookDefault,
          vehicle: editDriverModal.vehicleId
            ? {
                id: editDriverModal.vehicleId,
                makeModel: editDriverModal.makeModel,
                registrationNumber: editDriverModal.registrationNumber,
                vehicleType: editDriverModal.vehicleType,
                color: editDriverModal.color,
                seatCapacity: Number(editDriverModal.seatCapacity),
                acAvailable: editDriverModal.acAvailable,
                verificationStatus: editDriverModal.verificationStatus,
              }
            : undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Failed to update driver.', 'error');
        return;
      }
      showToast('Driver & vehicle details updated.', 'success');
      setEditDriverModal(null);
      await loadAll();
    } catch {
      showToast('Network error updating driver.', 'error');
    } finally {
      setSavingDriver(false);
    }
  };

  const handleOpenViewRide = async (rideId: string) => {
    const res = await authFetch(`/api/admin/rides/${rideId}`);
    if (res.ok) {
      const d = await res.json();
      setViewRideDetail(d.ride);
    } else {
      showToast('Could not load trip details.', 'error');
    }
  };

  const handleOpenEditRide = (r: any) => {
    setEditRideModal({
      id: r.id,
      originCity: r.originCity || '',
      originAddress: r.originAddress || '',
      destinationCity: r.destinationCity || '',
      destinationAddress: r.destinationAddress || '',
      departureTime: toDatetimeLocal(r.departureTime),
      estimatedArrivalTime: toDatetimeLocal(r.estimatedArrivalTime),
      distanceKm: r.distanceKm || 0,
      durationMinutes: r.durationMinutes || 0,
      totalSeats: r.totalSeats || 4,
      availableSeats: r.availableSeats ?? 3,
      pricePerSeatInr: Math.round((r.pricePerSeatPaise || 0) / 100),
      luggageAllowance: r.luggageAllowance || '',
      musicPreference: r.musicPreference || '',
      smokingAllowed: Boolean(r.smokingAllowed),
      petsAllowed: Boolean(r.petsAllowed),
      womenOnly: Boolean(r.womenOnly),
      instantBook: Boolean(r.instantBook),
      instructions: r.instructions || '',
      status: r.status || 'scheduled',
      commissionOverrideType: r.commissionOverrideType || 'none',
      commissionOverrideFixedInr: r.commissionOverrideType === 'fixed' ? Math.round((r.commissionOverrideValue || 0) / 100) : 50,
      commissionOverridePct: r.commissionOverrideType === 'percentage' ? (r.commissionOverrideValue || 1000) / 100 : 10,
    });
  };

  const handleSaveRideEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRideModal) return;
    setSavingRide(true);
    try {
      const res = await authFetch(`/api/admin/rides/${editRideModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          originCity: editRideModal.originCity,
          originAddress: editRideModal.originAddress,
          destinationCity: editRideModal.destinationCity,
          destinationAddress: editRideModal.destinationAddress,
          departureTime: editRideModal.departureTime ? new Date(editRideModal.departureTime).toISOString() : undefined,
          estimatedArrivalTime: editRideModal.estimatedArrivalTime
            ? new Date(editRideModal.estimatedArrivalTime).toISOString()
            : undefined,
          distanceKm: Number(editRideModal.distanceKm),
          durationMinutes: Number(editRideModal.durationMinutes),
          totalSeats: Number(editRideModal.totalSeats),
          availableSeats: Number(editRideModal.availableSeats),
          pricePerSeatInr: Number(editRideModal.pricePerSeatInr),
          luggageAllowance: editRideModal.luggageAllowance,
          musicPreference: editRideModal.musicPreference,
          smokingAllowed: editRideModal.smokingAllowed,
          petsAllowed: editRideModal.petsAllowed,
          womenOnly: editRideModal.womenOnly,
          instantBook: editRideModal.instantBook,
          instructions: editRideModal.instructions,
          status: editRideModal.status,
          commissionOverrideType: editRideModal.commissionOverrideType,
          commissionOverrideFixedInr: Number(editRideModal.commissionOverrideFixedInr),
          commissionOverridePct: Number(editRideModal.commissionOverridePct),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Failed to update trip.', 'error');
        return;
      }
      showToast('Trip details updated.', 'success');
      setEditRideModal(null);
      await loadAll();
    } catch {
      showToast('Network error updating trip.', 'error');
    } finally {
      setSavingRide(false);
    }
  };

  const handleQuickRideStatus = async (rideId: string, status: 'active' | 'completed' | 'cancelled') => {
    const res = await authFetch(`/api/admin/rides/${rideId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(`Trip marked as ${status}.`, 'success');
      await loadAll();
    } else {
      showToast(d.error || 'Failed to update trip status.', 'error');
    }
  };

  const handleOpenViewBooking = async (bookingId: string) => {
    const res = await authFetch(`/api/admin/bookings/${bookingId}`);
    if (res.ok) {
      const d = await res.json();
      setViewBookingDetail(d.booking);
    } else {
      showToast('Could not load booking details.', 'error');
    }
  };

  const handleOpenEditBooking = (b: any) => {
    setEditBookingModal({
      id: b.id,
      passengerName: b.passengerName || '',
      originCity: b.originCity || '',
      destinationCity: b.destinationCity || '',
      pickupStop: b.pickupStop || '',
      dropoffStop: b.dropoffStop || '',
      seatsBooked: b.seatsBooked || 1,
      paymentMethod: b.paymentMethod || 'cashfree',
      bookingStatus: b.bookingStatus || 'requested',
      paymentStatus: b.paymentStatus || 'pending_trip_start',
      cancellationReason: b.cancellationReason || '',
    });
  };

  const handleSaveBookingEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBookingModal) return;
    setSavingBooking(true);
    try {
      const res = await authFetch(`/api/admin/bookings/${editBookingModal.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          pickupStop: editBookingModal.pickupStop,
          dropoffStop: editBookingModal.dropoffStop,
          seatsBooked: Number(editBookingModal.seatsBooked),
          paymentMethod: editBookingModal.paymentMethod,
          bookingStatus: editBookingModal.bookingStatus,
          paymentStatus: editBookingModal.paymentStatus,
          cancellationReason: editBookingModal.cancellationReason,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Failed to update booking.', 'error');
        return;
      }
      showToast('Booking updated successfully.', 'success');
      setEditBookingModal(null);
      await loadAll();
    } catch {
      showToast('Network error updating booking.', 'error');
    } finally {
      setSavingBooking(false);
    }
  };

  const handleQuickBookingStatus = async (
    bookingId: string,
    bookingStatus: 'confirmed' | 'rejected' | 'completed'
  ) => {
    const res = await authFetch(`/api/admin/bookings/${bookingId}`, {
      method: 'PATCH',
      body: JSON.stringify({ bookingStatus }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(`Booking ${bookingStatus}.`, 'success');
      await loadAll();
    } else {
      showToast(d.error || 'Failed to update booking.', 'error');
    }
  };

  const handleSaveRuleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRuleModal) return;
    const res = await authFetch(`/api/admin/commissions/${editRuleModal.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: editRuleModal.name,
        commissionType: editRuleModal.commissionType,
        fixedInr: Number(editRuleModal.fixedInr),
        percentage: Number(editRuleModal.percentage),
        minCommissionInr: Number(editRuleModal.minInr),
        maxCommissionInr: Number(editRuleModal.maxInr),
      }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast('Commission rule updated.', 'success');
      setEditRuleModal(null);
      await loadAll();
    } else {
      showToast(d.error || 'Failed to update rule.', 'error');
    }
  };

  const handleSaveReviewEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editReviewModal) return;
    const res = await authFetch(`/api/admin/reviews/${editReviewModal.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        rating: Number(editReviewModal.rating),
        comment: editReviewModal.comment,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast('Review updated & driver rating recalculated.', 'success');
      setEditReviewModal(null);
      await loadAll();
    } else {
      showToast(d.error || 'Failed to update review.', 'error');
    }
  };

  const handleSaveTicketEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTicketModal) return;
    const res = await authFetch(`/api/admin/support-tickets/${editTicketModal.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: editTicketModal.status,
        priority: editTicketModal.priority,
        adminNotes: editTicketModal.adminNotes,
        sendEmail: editTicketModal.sendEmail !== false,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      if (d.emailSent) {
        showToast(`Ticket saved & resolution emailed from ${d.fromAddress || 'info@ridemitra.live'}.`, 'success');
      } else if (editTicketModal.sendEmail !== false && d.emailError) {
        showToast(`Ticket saved (in-app alert sent). Email note: ${d.emailError}`, 'info');
      } else {
        showToast('Support ticket saved & user notified.', 'success');
      }
      setEditTicketModal(null);
      await loadAll();
    } else {
      showToast(d.error || 'Failed to update ticket.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const res = await authFetch(confirmDelete.endpoint, { method: 'DELETE' });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || 'Delete operation failed.', 'error');
        return;
      }
      showToast('Record deleted permanently.', 'success');
      setConfirmDelete(null);
      await loadAll();
    } catch {
      showToast('Network error deleting record.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const activeChartSeries = overview?.charts?.[chartPeriod] || [];
  const maxGross = Math.max(10000, ...activeChartSeries.map((c) => c.grossPaise));
  const driversList = users.filter((u) => u.driverProfile);
  const passengersList = users.filter((u) => (u.roles || []).includes('passenger'));

  const matchesScopeFilter = (isDemo: boolean) => {
    return !isDemo;
  };

  const filteredUsers = (effectiveActiveTab === 'users' ? users : passengersList).filter((u) => {
    if (!matchesScopeFilter(Boolean(u.isDemo))) return false;
    if (
      userRoleFilter !== 'all' &&
      !(u.roles || []).includes(userRoleFilter) &&
      u.role !== userRoleFilter
    ) {
      return false;
    }
    if (userSearch.trim()) {
      const q = userSearch.trim().toLowerCase();
      const hay = `${u.fullName} ${u.email} ${u.phone || ''} ${u.city || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredDrivers = driversList.filter((u) => {
    if (!matchesScopeFilter(Boolean(u.isDemo))) return false;
    if (driverStatusFilter !== 'all') {
      if (driverStatusFilter === 'temporarily_restricted') {
        if (u.driverProfile?.accountStatus !== 'temporarily_restricted') return false;
      } else if (u.driverProfile?.licenseStatus !== driverStatusFilter) {
        return false;
      }
    }
    if (driverSearch.trim()) {
      const q = driverSearch.trim().toLowerCase();
      const veh = u.vehicles?.[0];
      const hay = `${u.fullName} ${u.email} ${u.phone || ''} ${u.driverProfile?.licenseNumber || ''} ${veh?.makeModel || ''} ${veh?.registrationNumber || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredRides = rides.filter((r) => {
    if (!matchesScopeFilter(Boolean(r.isDemo))) return false;
    if (rideStatusFilter !== 'all' && r.status !== rideStatusFilter) return false;
    if (rideSearch.trim()) {
      const q = rideSearch.trim().toLowerCase();
      const hay = `${r.originCity} ${r.destinationCity} ${r.driverName} ${r.vehicleModel} ${r.regNumber}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredBookings = bookings.filter((b) => {
    if (!matchesScopeFilter(Boolean(b.isDemo))) return false;
    if (bookingStatusFilter !== 'all' && b.bookingStatus !== bookingStatusFilter) return false;
    if (bookingSearch.trim()) {
      const q = bookingSearch.trim().toLowerCase();
      const hay = `${b.passengerName} ${b.originCity} ${b.destinationCity} ${b.bookingStatus} ${b.paymentStatus} ${b.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="min-h-[calc(100vh-4rem)] flex bg-[#F8FAFC] pb-20 md:pb-0">
      {/* Desktop Categorized Sidebar */}
      <aside className="hidden lg:flex flex-col w-68 bg-[#14213D] text-white shrink-0 p-4 space-y-4">
        <div className="px-3 py-2.5 rounded-xl bg-white/10 border border-white/10 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
            {adminUser?.roleName || 'Super Administrator'}
          </div>
          <div className="text-xs font-semibold text-white truncate">
            {adminUser?.fullName || profile?.fullName || 'Platform Admin'}
          </div>
          <div className="text-[11px] text-slate-300 truncate">
            {adminUser?.email || profile?.email}
          </div>
        </div>

        <div className="space-y-4">
          {sidebarGroups.map((groupName) => (
            <div key={groupName} className="space-y-1">
              <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {groupName}
              </div>
              {sidebarItems
                .filter((i) => i.group === groupName)
                .map((item) => {
                  const Icon = item.icon;
                  const active = effectiveActiveTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer text-left ${
                        active
                          ? 'bg-[#20A66A] text-white'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 lg:hidden flex">
          <div className="w-72 bg-[#14213D] text-white p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center justify-between px-2 pb-2 border-b border-white/10">
              <div>
                <div className="font-bold text-sm">Admin Navigation</div>
                <div className="text-[11px] text-sky-300">{adminUser?.roleName || 'Super Administrator'}</div>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            {sidebarGroups.map((groupName) => (
              <div key={groupName} className="space-y-1">
                <div className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {groupName}
                </div>
                {sidebarItems
                  .filter((i) => i.group === groupName)
                  .map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          selectTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold text-left ${
                          effectiveActiveTab === item.id ? 'bg-[#20A66A] text-white' : 'text-slate-300'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
              </div>
            ))}
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-5">
        {/* Clean Admin Header (All sections accessed from left Sidebar / mobile drawer) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-50 border border-slate-200 text-[#14213D] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-[#14213D]">
                  {sidebarItems.find((i) => i.id === effectiveActiveTab)?.label}
                </h1>
                <span className="px-2.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
                  {adminUser?.roleName || 'Super Administrator'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Full Application Control · Supabase Auth Governance, Team Roles, Rides, Bookings, {gwName} &amp; Audit · INR (₹)
              </p>
            </div>
          </div>
        </div>

        {/* TAB: TEAM ROLES & STAFF ACCESS */}
        {effectiveActiveTab === 'team-roles' && <TeamRolesPanel />}

        {/* TAB: DASHBOARD */}
        {effectiveActiveTab === 'dashboard' && !overview && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
            <p className="text-sm text-slate-600">
              {loading ? 'Loading Super Admin overview...' : 'Could not load overview metrics.'}
            </p>
            {!loading && (
              <button
                type="button"
                onClick={() => loadAll()}
                className="px-4 py-2 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
              >
                Retry Loading
              </button>
            )}
          </div>
        )}
        {effectiveActiveTab === 'dashboard' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
              {[
                { label: 'Commission Generated', value: formatINR(overview.stats.totalAdminCommissionPaise), mono: true, highlight: true },
                { label: 'Commission Collected', value: formatINR(overview.stats.collectedCommissionPaise), mono: true },
                { label: 'Pending Commission', value: formatINR(overview.stats.pendingCommissionPaise), mono: true },
                { label: 'Pending Verifications', value: overview.stats.pendingVerificationCount },
                { label: 'Restricted Drivers', value: overview.stats.restrictedDrivers },
                { label: 'Active Drivers', value: overview.stats.activeDrivers },
                { label: 'Completed Trips', value: overview.stats.completedTrips },
                { label: 'Cancelled Trips', value: overview.stats.cancelledTrips },
                { label: 'Total Trip Value', value: formatINR(overview.stats.totalBookingValuePaise), mono: true },
                { label: 'Open Support Tickets', value: overview.stats.openSupportTickets },
              ].map((stat) => (
                <div key={stat.label} className="bg-white rounded-2xl border border-slate-200 p-4">
                  <div className="text-xs font-medium text-slate-500">{stat.label}</div>
                  <div
                    className={`text-xl font-extrabold mt-1 tabular-nums ${
                      stat.mono ? 'font-mono' : ''
                    } ${stat.highlight ? 'text-[#20A66A]' : 'text-[#14213D]'}`}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {pendingSettlementsCount > 0 && (
              <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs sm:text-sm text-sky-950 font-semibold">
                  {pendingSettlementsCount} driver UPI commission settlement proof(s) awaiting manual verification.
                </div>
                <button
                  type="button"
                  onClick={() => selectTab('verifications')}
                  className="px-4 py-2 rounded-xl bg-[#14213D] text-white text-xs font-semibold cursor-pointer"
                >
                  Open Verification Queue
                </button>
              </div>
            )}

            {/* Revenue Chart */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#14213D]">Completed Trip Value vs 10% Platform Commission</h2>
                  <p className="text-xs text-slate-500">Live platform revenue ledger (INR ₹)</p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setChartPeriod(p)}
                      className={`px-3 py-1.5 rounded-md font-semibold capitalize cursor-pointer ${
                        chartPeriod === p ? 'bg-white text-[#14213D] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-7 gap-3 items-end h-52 pt-4">
                {activeChartSeries.map((item) => {
                  const grossH = Math.max(4, Math.round((item.grossPaise / maxGross) * 140));
                  const commH = Math.max(2, Math.round((item.commissionPaise / maxGross) * 140));
                  return (
                    <div key={item.label} className="flex flex-col items-center justify-end h-full gap-1.5">
                      <div className="text-[10px] font-mono tabular-nums text-slate-500">
                        {formatINR(item.commissionPaise)}
                      </div>
                      <div className="flex items-end gap-1 h-36">
                        <div
                          style={{ height: `${grossH}px` }}
                          title={`Gross: ${formatINR(item.grossPaise)}`}
                          className="w-3 sm:w-5 rounded-t bg-[#14213D] transition-all"
                        />
                        <div
                          style={{ height: `${commH}px` }}
                          title={`Commission: ${formatINR(item.commissionPaise)}`}
                          className="w-3 sm:w-5 rounded-t bg-[#20A66A] transition-all"
                        />
                      </div>
                      <div className="text-[11px] font-medium text-slate-600 truncate max-w-full">
                        {item.label}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-6 text-xs text-slate-600 pt-2 border-t border-slate-100">
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-3 rounded bg-[#14213D]" /> Completed Trip Gross Value (₹)
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-3 h-3 rounded bg-[#20A66A]" /> 10% Admin Commission (₹)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TAB: TRIPWISE CASHFREE PAYMENTS */}
        {effectiveActiveTab === 'tripwise-payments' && (
          <TripwisePaymentsView
            role="admin"
            data={tripwiseData}
            loading={loading}
            searchValue={tripwiseSearch}
            onSearchChange={setTripwiseSearch}
            statusFilter={tripwiseStatusFilter}
            onStatusFilterChange={setTripwiseStatusFilter}
          />
        )}

        {/* TAB: PAYMENT VERIFICATION */}
        {effectiveActiveTab === 'verifications' && (() => {
          const allSettlements = commMgmt?.settlements || [];
          const pendingPayments = allSettlements.filter((s) => s.status === 'payment_verification');
          const reviewedPayments = allSettlements.filter((s) => s.status !== 'payment_verification');

          return (
            <div className="space-y-6">
              {/* Pending Driver Payments Queue */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#14213D]">
                      Pending Driver Payments ({pendingPayments.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Review each driver&apos;s uploaded UPI payment screenshot and UTR number, then Approve or Reject with a single click.
                    </p>
                  </div>
                </div>

                {pendingPayments.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
                    All pending driver commission payments have been verified.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {pendingPayments.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                      >
                        <div className="flex flex-col sm:flex-row items-start gap-4">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectSettlement(s);
                              setReviewNotes(s.adminNotes || '');
                            }}
                            title="Click to enlarge uploaded screenshot"
                            className="shrink-0 rounded-xl border border-slate-200 bg-white p-1 hover:border-[#20A66A] transition-colors cursor-pointer"
                          >
                            <img
                              src={s.screenshotDataUrl}
                              alt={`Payment screenshot for UTR ${s.utrNumber}`}
                              className="w-24 h-24 sm:w-28 sm:h-28 object-cover rounded-lg"
                            />
                          </button>

                          <div className="space-y-1.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#14213D]">{s.driverName}</span>
                              <span className="text-slate-500">{s.driverPhone || s.driverEmail}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                              <span>
                                UTR Number:{' '}
                                <span className="font-mono font-bold text-[#14213D]">{s.utrNumber}</span>
                              </span>
                              <span>
                                Amount:{' '}
                                <span className="font-mono tabular-nums font-extrabold text-[#20A66A] text-sm">
                                  {formatINR(s.amountPaise)}
                                </span>
                              </span>
                              <span>
                                Unpaid Rides Covered:{' '}
                                <span className="font-mono font-semibold text-[#14213D]">{s.rideCount}</span>
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              Submitted:{' '}
                              {new Date(s.createdAt).toLocaleString('en-IN', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}{' '}
                              · Account: <span className="capitalize font-semibold">{s.driverAccountStatus.replace('_', ' ')}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setInspectSettlement(s);
                                setReviewNotes(s.adminNotes || '');
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#14213D] underline cursor-pointer pt-0.5"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#20A66A]" />
                              Enlarge Screenshot &amp; Add Note
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={reviewingId === s.id}
                            onClick={() => handleReviewSettlement(s.id, 'approve')}
                            className="px-4 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                          >
                            {reviewingId === s.id ? 'Processing...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={reviewingId === s.id}
                            onClick={() => handleReviewSettlement(s.id, 'reject')}
                            className="px-4 py-2.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 disabled:opacity-60 text-red-700 text-xs font-bold cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Reviewed History */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#14213D]">
                  Verification History ({reviewedPayments.length})
                </h3>
                {reviewedPayments.length === 0 ? (
                  <p className="text-xs text-slate-500">No reviewed commission settlements yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-4">Driver</th>
                          <th className="py-2 pr-4">UTR Number</th>
                          <th className="py-2 pr-4 text-right">Amount</th>
                          <th className="py-2 pr-4">Screenshot</th>
                          <th className="py-2 pr-4">Decision</th>
                          <th className="py-2 pr-4">Admin Notes</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reviewedPayments.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2.5 pr-4">
                              <div className="font-semibold text-[#14213D]">{s.driverName}</div>
                              <div className="text-slate-500">{s.driverPhone || s.driverEmail}</div>
                            </td>
                            <td className="py-2.5 pr-4 font-mono font-semibold text-[#14213D]">{s.utrNumber}</td>
                            <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold">
                              {formatINR(s.amountPaise)}
                            </td>
                            <td className="py-2.5 pr-4">
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectSettlement(s);
                                  setReviewNotes(s.adminNotes || '');
                                }}
                                className="inline-flex items-center gap-1.5 text-[#14213D] font-semibold underline cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#20A66A]" />
                                View Screenshot
                              </button>
                            </td>
                            <td className="py-2.5 pr-4 font-semibold capitalize">
                              <span className={s.status === 'approved' ? 'text-[#20A66A]' : 'text-red-700'}>
                                {s.status}
                              </span>
                            </td>
                            <td className="py-2.5 pr-4 text-slate-600">{s.adminNotes || '—'}</td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDelete({
                                    title: 'Delete Settlement Record',
                                    message: `Delete settlement submission UTR ${s.utrNumber} (${formatINR(s.amountPaise)})?`,
                                    endpoint: `/api/admin/settlements/${s.id}`,
                                  })
                                }
                                className="px-2 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" /> Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* TAB: COMMISSION & DRIVER WALLET MANAGEMENT */}
        {effectiveActiveTab === 'commissions' && (
          <div className="space-y-6">
            {/* Search & Filters + CSV Export */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-[#14213D]">
                  Commission Ledger & Driver Compliance Console
                </h2>
                <button
                  type="button"
                  onClick={handleDownloadAdminCsv}
                  className="px-4 py-2 rounded-xl bg-[#14213D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Excel CSV
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search driver name, phone, ride ID, or UTR..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Commission Pending</option>
                  <option value="payment_verification">Awaiting Verification</option>
                  <option value="paid">Commission Paid</option>
                  <option value="temporarily_restricted">Restricted Drivers</option>
                  <option value="reversed">Reversed / Cancelled</option>
                </select>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  aria-label="From date"
                  className="h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  aria-label="To date"
                  className="h-10 px-3 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              {commMgmt && (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 pt-1">
                  {[
                    { label: 'Generated', val: formatINR(commMgmt.summary.totalGeneratedPaise), mono: true },
                    { label: 'Collected', val: formatINR(commMgmt.summary.totalCollectedPaise), mono: true },
                    { label: 'Pending Dues', val: formatINR(commMgmt.summary.totalPendingPaise), mono: true },
                    { label: `${gwName} Paid Rides`, val: commMgmt.summary.cashPaidRidesCount },
                    { label: 'Verify Queue', val: commMgmt.summary.pendingVerificationCount },
                    { label: 'Active Drivers', val: commMgmt.summary.activeDriversCount },
                    { label: 'With Pending Dues', val: commMgmt.summary.pendingCommissionDriversCount },
                    { label: 'Restricted Drivers', val: commMgmt.summary.restrictedDriversCount },
                  ].map((m) => (
                    <div key={m.label} className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                      <div className="text-[11px] text-slate-500 font-medium">{m.label}</div>
                      <div className={`text-sm font-extrabold text-[#14213D] mt-0.5 ${m.mono ? 'font-mono tabular-nums' : ''}`}>
                        {m.val}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Driver Compliance & Wallet Table */}
            {commMgmt && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 overflow-x-auto">
                <h3 className="text-sm font-bold text-[#14213D]">
                  Driver Commission Compliance ({commMgmt.drivers.length})
                </h3>
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Driver</th>
                      <th className="py-2 pr-4">Unpaid Rides</th>
                      <th className="py-2 pr-4 text-right">Pending Due</th>
                      <th className="py-2 pr-4 text-right">Paid Total</th>
                      <th className="py-2 pr-4">Account Status</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {commMgmt.drivers.map((d) => (
                      <tr key={d.id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-semibold text-[#14213D]">
                            {d.fullName}
                          </div>
                          <div className="text-slate-500">{d.phone || d.email} · {d.city}</div>
                        </td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums font-bold">
                          {d.unpaidCompletedRidesCount} / 2
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                          {formatINR(d.pendingCommissionPaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#20A66A] font-semibold">
                          {formatINR(d.paidCommissionPaise)}
                        </td>
                        <td className="py-2.5 pr-4 font-semibold capitalize">
                          <span
                            className={
                              d.accountStatus === 'temporarily_restricted'
                                ? 'text-red-700'
                                : d.accountStatus === 'payment_verification'
                                ? 'text-sky-700'
                                : d.accountStatus === 'payment_pending'
                                ? 'text-amber-700'
                                : 'text-[#20A66A]'
                            }
                          >
                            {d.accountStatus.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenDriverLedger(d.id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer"
                          >
                            Ledger
                          </button>
                          {d.accountStatus !== 'temporarily_restricted' ? (
                            <button
                              type="button"
                              onClick={() => handleDriverAccess(d.id, 'restrict')}
                              className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer"
                            >
                              Restrict
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleDriverAccess(d.id, 'restore')}
                              className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white font-semibold cursor-pointer"
                            >
                              Restore
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Cashfree Settlement Mode Banner */}
            <div
              className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                payoutGatewayConfig?.payoutsMode === 'payouts_v2' ||
                payoutGatewayConfig?.payoutsMode === 'pg_direct' ||
                payoutGatewayConfig?.configured
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-amber-50 border-amber-300'
              }`}
            >
              <div className="flex items-start gap-3">
                {payoutGatewayConfig?.payoutsMode === 'payouts_v2' ||
                payoutGatewayConfig?.payoutsMode === 'pg_direct' ||
                payoutGatewayConfig?.configured ? (
                  <CheckCircle2 className="w-5 h-5 text-[#20A66A] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div
                    className={`text-xs font-extrabold ${
                      payoutGatewayConfig?.payoutsMode === 'payouts_v2' ||
                      payoutGatewayConfig?.payoutsMode === 'pg_direct' ||
                      payoutGatewayConfig?.configured
                        ? 'text-[#0B7A53]'
                        : 'text-amber-950'
                    }`}
                  >
                    {payoutGatewayConfig?.payoutsMode === 'payouts_v2' || payoutGatewayConfig?.configured
                      ? `Cashfree Payouts V2 Auto-Transfer Live (${payoutGatewayConfig.environment.toUpperCase()} · ${payoutGatewayConfig.clientIdMasked})`
                      : payoutGatewayConfig?.payoutsMode === 'pg_direct'
                      ? `Cashfree App ID & Secret Key Active (${payoutGatewayConfig.environment.toUpperCase()} · ${payoutGatewayConfig.clientIdMasked}) — PG Direct Settlement Mode`
                      : 'Cashfree Credentials Needed'}
                  </div>
                  <p
                    className={`text-xs ${
                      payoutGatewayConfig?.payoutsMode === 'payouts_v2' ||
                      payoutGatewayConfig?.payoutsMode === 'pg_direct' ||
                      payoutGatewayConfig?.configured
                        ? 'text-emerald-900'
                        : 'text-amber-900'
                    }`}
                  >
                    {payoutGatewayConfig?.payoutsMode === 'payouts_v2' || payoutGatewayConfig?.configured
                      ? 'Driver NEFT/UPI payouts and Admin Commission transfers execute directly through Cashfree Payouts V2.'
                      : payoutGatewayConfig?.payoutsMode === 'pg_direct'
                      ? 'Passenger fares settle from Cashfree PG directly to your merchant bank account. Use Live Cashfree Settlements below, 1-click Pay UPI links, or Bank NEFT UTR tracking for driver and commission settlements.'
                      : 'Save your Cashfree App ID & Secret Key under Platform UPI & QR to enable live settlement tracking and payouts.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={testingPayoutGateway}
                  onClick={handleTestPayoutGateway}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#14213D] text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {testingPayoutGateway ? 'Testing...' : 'Test Connection'}
                </button>
                <button
                  type="button"
                  onClick={() => selectTab('upi-settings')}
                  className="px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-[#0B7A53] hover:bg-emerald-100 text-xs font-bold cursor-pointer"
                >
                  Cashfree Keys Settings
                </button>
              </div>
            </div>

            {/* Live Cashfree PG Settlements Sync */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#14213D]">
                    Live Cashfree PG Order Settlements ({cfSettlements.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Real-time settlement schedule, amount, and bank UTR pulled directly from Cashfree PG using your App ID &amp; Secret Key.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingCfSettlements}
                  onClick={handleRefreshCashfreeSettlements}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-[#14213D] text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {loadingCfSettlements ? 'Syncing Cashfree...' : 'Sync Cashfree Settlements'}
                </button>
              </div>
              {cfSettlements.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No live Cashfree PG orders found yet. Once passengers pay via Cashfree, live bank settlement schedules appear here.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4">Cashfree Order ID</th>
                        <th className="py-2 pr-4 text-right">Collected</th>
                        <th className="py-2 pr-4 text-right">PG Settlement</th>
                        <th className="py-2 pr-4">Scheduled / Settled Time</th>
                        <th className="py-2 pr-4">Settlement UTR / ID</th>
                        <th className="py-2">PG Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cfSettlements.map((cs) => (
                        <tr key={cs.paymentId}>
                          <td className="py-2.5 pr-4 font-mono font-semibold text-[#14213D]">
                            {cs.orderId}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                            {formatINR(cs.amountPaise)}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold text-[#20A66A]">
                            {cs.ok && typeof cs.settlementAmount === 'number'
                              ? `₹${cs.settlementAmount.toFixed(2)}`
                              : '—'}
                          </td>
                          <td className="py-2.5 pr-4 text-slate-600 tabular-nums">
                            {cs.transferTime
                              ? new Date(cs.transferTime).toLocaleString('en-IN', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })
                              : 'Pending bank cycle'}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-600">
                            {cs.transferUtr || cs.cfSettlementId || 'Awaiting bank UTR'}
                          </td>
                          <td className="py-2.5">
                            {cs.ok ? (
                              <span className="font-semibold text-[#0B7A53]">
                                {cs.transferUtr ? 'Settled to Merchant Bank' : 'Scheduled by Cashfree PG'}
                              </span>
                            ) : (
                              <span className="text-slate-500">{cs.error || cs.paymentStatus}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Admin Commission Immediate Payout to Bank Account (NEFT) or UPI ID */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-[#20A66A]" />
                    Admin Commission Instant Payout (NEFT Bank &amp; UPI ID)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Send your earned platform commission immediately to your Bank Account via NEFT or to your UPI ID — released instantly with zero pending or in-progress holds.
                  </p>
                </div>
                {adminCommSummary && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                      Earned: <span className="font-mono text-[#14213D]">{formatINR(adminCommSummary.totalCommissionEarnedPaise)}</span>
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                      Sent: <span className="font-mono text-[#14213D]">{formatINR(adminCommSummary.totalTransferredPaise)}</span>
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 font-bold text-[#0B7A53]">
                      Available: <span className="font-mono">{formatINR(adminCommSummary.availableToTransferPaise)}</span>
                    </span>
                  </div>
                )}
              </div>

              <form onSubmit={handleSendAdminCommissionPayout} className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminPayoutMethod('neft')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                      adminPayoutMethod === 'neft'
                        ? 'bg-[#14213D] text-white border-[#14213D]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    NEFT Bank Account Transfer
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminPayoutMethod('upi')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                      adminPayoutMethod === 'upi'
                        ? 'bg-[#14213D] text-white border-[#14213D]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    UPI ID Instant Transfer
                  </button>
                  {adminCommSummary && adminCommSummary.availableToTransferPaise > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAdminPayoutAmountInr(
                          (adminCommSummary.availableToTransferPaise / 100).toFixed(2)
                        )
                      }
                      className="ml-auto px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-[#0B7A53] text-xs font-semibold cursor-pointer"
                    >
                      Use Full Available ({formatINR(adminCommSummary.availableToTransferPaise)})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Transfer Amount (INR) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={adminPayoutAmountInr}
                      onChange={(e) => setAdminPayoutAmountInr(e.target.value)}
                      placeholder="e.g., 1500.00"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Account Holder / Beneficiary Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={adminPayoutHolder}
                      onChange={(e) => setAdminPayoutHolder(e.target.value)}
                      placeholder="e.g., RideMitra Mobility India"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>

                  {adminPayoutMethod === 'neft' ? (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Bank Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={adminPayoutBankName}
                          onChange={(e) => setAdminPayoutBankName(e.target.value)}
                          placeholder="e.g., HDFC Bank"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Bank Account Number *
                        </label>
                        <input
                          type="text"
                          required
                          value={adminPayoutAccNumber}
                          onChange={(e) => setAdminPayoutAccNumber(e.target.value)}
                          placeholder="8-20 digit account number"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Bank IFSC Code *
                        </label>
                        <input
                          type="text"
                          required
                          value={adminPayoutIfsc}
                          onChange={(e) => setAdminPayoutIfsc(e.target.value.toUpperCase())}
                          placeholder="HDFC0000512"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs uppercase"
                        />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Destination UPI ID *
                      </label>
                      <input
                        type="text"
                        required
                        value={adminPayoutUpiId}
                        onChange={(e) => setAdminPayoutUpiId(e.target.value)}
                        placeholder="admin@okhdfcbank"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                      />
                    </div>
                  )}

                  <div className={adminPayoutMethod === 'neft' ? 'lg:col-span-1' : 'lg:col-span-1'}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Bank NEFT UTR / UPI Ref (Optional)
                    </label>
                    <input
                      type="text"
                      value={adminPayoutCustomRef}
                      onChange={(e) => setAdminPayoutCustomRef(e.target.value)}
                      placeholder="Paste bank UTR / UPI txn ref"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                    />
                  </div>
                  <div className={adminPayoutMethod === 'neft' ? 'lg:col-span-1' : 'lg:col-span-1'}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Transfer Note (Optional)
                    </label>
                    <input
                      type="text"
                      value={adminPayoutNotes}
                      onChange={(e) => setAdminPayoutNotes(e.target.value)}
                      placeholder="e.g., Daily commission sweep to treasury bank"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                </div>

                {adminPayoutError && (
                  <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>{adminPayoutError}</div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={adminPayoutSaveDefault}
                      onChange={(e) => setAdminPayoutSaveDefault(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Save as default admin {adminPayoutMethod === 'neft' ? 'NEFT bank account' : 'UPI ID'}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {adminPayoutMethod === 'upi' &&
                      adminPayoutUpiId.trim() &&
                      Number(adminPayoutAmountInr) >= 1 && (
                        <a
                          href={`upi://pay?pa=${encodeURIComponent(adminPayoutUpiId.trim())}&pn=${encodeURIComponent(adminPayoutHolder.trim() || 'RideMitra Admin')}&am=${Number(adminPayoutAmountInr).toFixed(2)}&cu=INR&tn=${encodeURIComponent('RideMitra Admin Commission')}`}
                          className="px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[#0B7A53] text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open UPI App ({formatINR(Math.round(Number(adminPayoutAmountInr) * 100))})
                        </a>
                      )}
                    <button
                      type="submit"
                      disabled={sendingAdminPayout}
                      className="px-4 py-2 rounded-xl bg-[#20A66A] hover:bg-[#198e59] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {sendingAdminPayout
                        ? 'Sending Immediately...'
                        : `Send via ${adminPayoutMethod.toUpperCase()} Immediately (No Pending)`}
                    </button>
                  </div>
                </div>
              </form>

              {adminCommPayouts.length > 0 && (
                <div className="overflow-x-auto pt-2 border-t border-slate-100">
                  <div className="text-xs font-bold text-[#14213D] mb-2">
                    Admin Commission Payout History ({adminCommPayouts.length})
                  </div>
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4">Date &amp; Time</th>
                        <th className="py-2 pr-4">Method</th>
                        <th className="py-2 pr-4">Destination Bank / UPI</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Reference</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminCommPayouts.map((ap) => (
                        <tr key={ap.id}>
                          <td className="py-2.5 pr-4 text-slate-600 tabular-nums">
                            {new Date(ap.settledAt).toLocaleString('en-IN', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="py-2.5 pr-4 font-bold uppercase text-[#14213D]">
                            {ap.transferMethod}
                          </td>
                          <td className="py-2.5 pr-4">
                            <div className="font-semibold text-[#14213D]">{ap.beneficiaryName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {ap.transferMethod === 'neft'
                                ? `${ap.bankName} · ${ap.bankAccountMasked} (${ap.bankIfsc})`
                                : ap.upiId || ap.bankAccountMasked}
                            </div>
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold text-[#20A66A]">
                            {formatINR(ap.amountPaise)}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-600">
                            <div>{ap.transferReference}</div>
                            {ap.gatewayTransferId && (
                              <div className="text-[10px] text-slate-400">CF #{ap.gatewayTransferId}</div>
                            )}
                          </td>
                          <td className="py-2.5">
                            <div className="font-semibold text-[#20A66A] capitalize">
                              {ap.status} ({ap.gatewayProvider === 'cashfree_payouts' ? 'Cashfree Live' : 'Ledger Only'})
                            </div>
                            {ap.gatewayTransferStatus && (
                              <div className="text-[10px] text-slate-500 font-mono">
                                {ap.gatewayTransferStatus}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Driver Bank Payouts & End-of-Day Settlement Queue */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#14213D]">
                    Driver Bank Payouts &amp; End-of-Day Settlement ({driverPayouts.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    90% net driver payouts are sent immediately to driver NEFT bank accounts or UPI IDs with zero pending or in-progress holds when you run the sweep.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={runningEod}
                  onClick={handleRunEodSweep}
                  className="px-4 py-2 rounded-xl bg-[#20A66A] hover:bg-[#198e59] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {runningEod ? 'Sending Payouts...' : 'Run End-of-Day Bank Payout Sweep'}
                </button>
              </div>
              {driverPayoutError && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>{driverPayoutError}</div>
                </div>
              )}
              {driverPayouts.length === 0 ? (
                <p className="text-xs text-slate-500">No driver payout records yet.</p>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Driver &amp; Corridor</th>
                      <th className="py-2 pr-4">Bank Account / UPI / IFSC</th>
                      <th className="py-2 pr-4 text-right">Gross Bill</th>
                      <th className="py-2 pr-4 text-right">10% Fee</th>
                      <th className="py-2 pr-4 text-right">90% Payout</th>
                      <th className="py-2 pr-4">Payout Status</th>
                      <th className="py-2 pr-4">Ref / Settled</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {driverPayouts.map((dp) => {
                      const isLiveCashfreeSettled =
                        dp.gatewayProvider === 'cashfree_payouts' && Boolean(dp.gatewayTransferId);
                      return (
                      <tr key={dp.id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-semibold text-[#14213D]">{dp.driverName || 'Driver'}</div>
                          <div className="text-[11px] text-slate-500">
                            {dp.originCity || ''} → {dp.destinationCity || ''}
                          </div>
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-[11px]">
                          <div>{dp.bankAccountMasked || 'Auto UPI / Linked Account'}</div>
                          <div className="text-slate-500">
                            {dp.transferMode ? `${dp.transferMode.toUpperCase()} · ` : ''}
                            {dp.bankIfscCode || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {formatINR(dp.grossPaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600">
                          {formatINR(dp.commissionDeductedPaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold text-[#20A66A]">
                          {formatINR(dp.netPayoutPaise)}
                        </td>
                        <td className="py-2.5 pr-4 font-semibold">
                          <div
                            className={
                              dp.payoutStatus === 'released'
                                ? isLiveCashfreeSettled ||
                                  dp.gatewayTransferStatus === 'PG_DIRECT_UTR_RECORDED'
                                  ? 'text-[#20A66A]'
                                  : dp.failureReason
                                  ? 'text-red-700'
                                  : 'text-[#0B7A53]'
                                : dp.payoutStatus === 'bank_details_required'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }
                          >
                            {dp.payoutStatus === 'released'
                              ? isLiveCashfreeSettled
                                ? 'Sent Live (Cashfree)'
                                : dp.gatewayTransferStatus === 'PG_DIRECT_UTR_RECORDED'
                                ? 'Bank / UPI UTR Verified'
                                : dp.failureReason
                                ? 'Gateway Error — Retry'
                                : 'Settled (PG Direct)'
                              : dp.payoutStatus.replace(/_/g, ' ')}
                          </div>
                          {dp.gatewayTransferStatus && (
                            <div className="text-[10px] font-mono text-slate-500">
                              {dp.gatewayTransferStatus}
                            </div>
                          )}
                          {dp.failureReason && (
                            <div className="text-[11px] font-normal text-red-700 max-w-[240px] break-words">
                              {dp.failureReason}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-500">
                          <div>{dp.upiOrBankRef || '—'}</div>
                          {dp.gatewayTransferId && (
                            <div className="text-[10px] text-slate-400">CF #{dp.gatewayTransferId}</div>
                          )}
                          {dp.settledAt ? (
                            <div>
                              {new Date(dp.settledAt).toLocaleDateString('en-IN')}
                            </div>
                          ) : dp.payoutDueAt ? (
                            <div>
                              EOD {new Date(dp.payoutDueAt).toLocaleDateString('en-IN')}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-2.5 text-right">
                          {dp.payoutStatus !== 'released' ? (
                            <button
                              type="button"
                              disabled={releasingPayoutId === dp.id}
                              onClick={() => handleReleaseDriverPayout(dp.id, false)}
                              className="px-2.5 py-1 rounded-lg bg-[#14213D] text-white font-semibold cursor-pointer disabled:opacity-60"
                            >
                              {releasingPayoutId === dp.id ? 'Sending...' : 'Send Now'}
                            </button>
                          ) : !isLiveCashfreeSettled && payoutGatewayConfig?.configured ? (
                            <button
                              type="button"
                              disabled={releasingPayoutId === dp.id}
                              onClick={() => handleReleaseDriverPayout(dp.id, true)}
                              className="px-2.5 py-1 rounded-lg bg-[#20A66A] hover:bg-[#198e59] text-white font-semibold cursor-pointer disabled:opacity-60"
                            >
                              {releasingPayoutId === dp.id ? 'Sending Live...' : 'Send Live to Bank/UPI'}
                            </button>
                          ) : editingPayoutRefId === dp.id ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                type="text"
                                value={payoutRefDraft}
                                onChange={(e) => setPayoutRefDraft(e.target.value)}
                                placeholder="Enter Bank UTR / UPI Ref"
                                className="h-8 w-36 px-2 rounded-lg border border-slate-300 font-mono text-[11px]"
                              />
                              <button
                                type="button"
                                disabled={savingPayoutRefId === dp.id}
                                onClick={() =>
                                  handleSaveDriverPayoutRef(
                                    dp.id,
                                    dp.transferMode === 'upi' ? 'upi' : 'bank_transfer'
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                              >
                                {savingPayoutRefId === dp.id ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPayoutRefId(null);
                                  setPayoutRefDraft('');
                                }}
                                className="px-2 py-1 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : !isLiveCashfreeSettled ? (
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {dp.driverUpiId && (
                                <a
                                  href={`upi://pay?pa=${encodeURIComponent(dp.driverUpiId)}&pn=${encodeURIComponent(dp.beneficiaryName || dp.driverName || 'Driver')}&am=${(dp.netPayoutPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`RideMitra ${dp.originCity || ''} ${dp.destinationCity || ''}`.trim())}`}
                                  className="px-2.5 py-1 rounded-lg bg-[#20A66A] hover:bg-[#198e59] text-white text-[11px] font-bold inline-flex items-center gap-1"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Pay UPI
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPayoutRefId(dp.id);
                                  setPayoutRefDraft(dp.upiOrBankRef || '');
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#14213D] text-[11px] font-semibold cursor-pointer"
                              >
                                Record Bank UTR
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-[#0B7A53]">Bank Settled</span>
                          )}
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Detailed Per-Ride Commission Ledger */}
            {commMgmt && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 overflow-x-auto">
                <h3 className="text-sm font-bold text-[#14213D]">
                  Per-Ride Commission Ledger ({commMgmt.ledger.length})
                </h3>
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Driver</th>
                      <th className="py-2 pr-4">Corridor & Ride ID</th>
                      <th className="py-2 pr-4">Passenger Payment</th>
                      <th className="py-2 pr-4 text-right">Trip Value</th>
                      <th className="py-2 pr-4 text-right">Driver (90%)</th>
                      <th className="py-2 pr-4 text-right">Commission (10%)</th>
                      <th className="py-2 pr-4">Status / UTR</th>
                      <th className="py-2 text-right">Override</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {commMgmt.ledger.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-semibold text-[#14213D]">{c.driverName}</div>
                          <div className="text-slate-500">{c.driverPhone}</div>
                        </td>
                        <td className="py-2.5 pr-4">
                          <div>
                            {c.originCity} → {c.destinationCity}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">{c.rideId.slice(0, 8)}</div>
                        </td>
                        <td className="py-2.5 pr-4 capitalize">
                          {c.paymentMethod} ({c.bookingPaymentStatus.replace('_', ' ')})
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {formatINR(c.commissionableAmountPaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {formatINR(c.driverNetPaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold text-[#20A66A]">
                          {formatINR(c.adminCommissionPaise)}
                        </td>
                        <td className="py-2.5 pr-4">
                          <div className="capitalize font-semibold">{c.status.replace('_', ' ')}</div>
                          {c.paymentReference && (
                            <div className="font-mono text-[10px] text-slate-500">{c.paymentReference}</div>
                          )}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setLedgerOverrideItem(c);
                              setLedgerNewStatus(
                                c.status === 'paid' ? 'paid' : c.status === 'reversed' ? 'reversed' : 'paid'
                              );
                              setLedgerRefInput(c.paymentReference || '');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#14213D] text-white font-semibold cursor-pointer"
                          >
                            Modify Status
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Instant Commission Calculator + Global Rule Editor */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <h2 className="text-base font-bold text-[#14213D]">Instant Commission Simulator</h2>
                <p className="text-xs text-slate-500">
                  Preview INR splits for completed rides (standard plan is 10% platform commission / 90% driver earnings).
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Completed Trip Fare (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={calcTripInr}
                      onChange={(e) => setCalcTripInr(Number(e.target.value))}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono tabular-nums text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCalcType('percentage')}
                      className={`py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        calcType === 'percentage' ? 'border-[#20A66A] bg-[#20A66A]/10 text-[#14213D]' : 'border-slate-200'
                      }`}
                    >
                      Percentage (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalcType('fixed')}
                      className={`py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        calcType === 'fixed' ? 'border-[#20A66A] bg-[#20A66A]/10 text-[#14213D]' : 'border-slate-200'
                      }`}
                    >
                      Fixed Fee (₹)
                    </button>
                  </div>

                  {calcType === 'fixed' ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Fixed Commission (₹)</label>
                      <input
                        type="number"
                        min={0}
                        value={calcFixedInr}
                        onChange={(e) => setCalcFixedInr(Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono tabular-nums text-sm"
                      />
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Rate (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          step={0.5}
                          value={calcPercent}
                          onChange={(e) => setCalcPercent(Number(e.target.value))}
                          className="w-full h-10 px-2.5 rounded-xl border border-slate-200 font-mono tabular-nums text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Min (₹)</label>
                        <input
                          type="number"
                          min={0}
                          value={calcMinInr}
                          onChange={(e) => setCalcMinInr(Number(e.target.value))}
                          className="w-full h-10 px-2.5 rounded-xl border border-slate-200 font-mono tabular-nums text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Max (₹)</label>
                        <input
                          type="number"
                          min={0}
                          value={calcMaxInr}
                          onChange={(e) => setCalcMaxInr(Number(e.target.value))}
                          className="w-full h-10 px-2.5 rounded-xl border border-slate-200 font-mono tabular-nums text-sm"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-[#14213D] text-white p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-300">Total Trip Amount</span>
                    <span className="font-mono tabular-nums font-bold">
                      {formatINR(calcResult.commissionableAmountPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-300">Platform Commission ({calcResult.effectivePercent}%)</span>
                    <span className="font-mono tabular-nums font-bold text-[#FFB703]">
                      {formatINR(calcResult.adminCommissionPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-white/15">
                    <span className="text-slate-200 font-semibold">Driver Earnings</span>
                    <span className="font-mono tabular-nums font-bold text-[#20A66A]">
                      {formatINR(calcResult.driverNetPaise)}
                    </span>
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleCreateRule}
                className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
              >
                <h2 className="text-base font-bold text-[#14213D]">Global Commission Plans</h2>
                <p className="text-xs text-slate-500">
                  Saved historical trip commission entries remain immutable when activating a new plan.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Plan Name</label>
                    <input
                      type="text"
                      required
                      value={ruleName}
                      onChange={(e) => setRuleName(e.target.value)}
                      placeholder="e.g. Standard 10% Commission Plan"
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                    <select
                      value={ruleType}
                      onChange={(e) => setRuleType(e.target.value as CommissionType)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Fixed Amount (₹)</option>
                    </select>
                  </div>
                  {ruleType === 'fixed' ? (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Fixed Fee (₹)</label>
                      <input
                        type="number"
                        min={0}
                        value={ruleFixedInr}
                        onChange={(e) => setRuleFixedInr(Number(e.target.value))}
                        className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                      />
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Percentage (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          step={0.5}
                          value={rulePercent}
                          onChange={(e) => setRulePercent(Number(e.target.value))}
                          className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Min (₹)</label>
                          <input
                            type="number"
                            min={0}
                            value={ruleMinInr}
                            onChange={(e) => setRuleMinInr(Number(e.target.value))}
                            className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Max (₹)</label>
                          <input
                            type="number"
                            min={0}
                            value={ruleMaxInr}
                            onChange={(e) => setRuleMaxInr(Number(e.target.value))}
                            className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-[#14213D] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleDefault}
                    onChange={(e) => setRuleDefault(e.target.checked)}
                    className="accent-[#20A66A] w-4 h-4"
                  />
                  <span>Activate immediately as Global Default</span>
                </label>

                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] text-white text-sm font-semibold cursor-pointer"
                >
                  Save Commission Rule
                </button>

                <div className="pt-3 border-t border-slate-100 space-y-2">
                  {commSettings.map((cs) => (
                    <div key={cs.id} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1">
                      <div>
                        <span className="font-semibold text-[#14213D]">{cs.name}</span> ·{' '}
                        <span className="font-mono">
                          {cs.commissionType === 'fixed'
                            ? formatINR(cs.fixedAmountPaise)
                            : `${(cs.percentageBps / 100).toFixed(1)}%`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {cs.isDefault ? (
                          <span className="text-[#20A66A] font-semibold mr-1">Active Default</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleActivateRule(cs.id)}
                            className="px-2.5 py-1 rounded-lg bg-[#14213D] text-white font-semibold cursor-pointer"
                          >
                            Activate
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setEditRuleModal({
                              id: cs.id,
                              name: cs.name,
                              commissionType: cs.commissionType,
                              fixedInr: Math.round((cs.fixedAmountPaise || 0) / 100),
                              percentage: (cs.percentageBps || 0) / 100,
                              minInr: Math.round((cs.minCommissionPaise || 0) / 100),
                              maxInr: Math.round((cs.maxCommissionPaise || 0) / 100),
                            })
                          }
                          className="px-2 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                        {!cs.isDefault && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Delete Commission Rule',
                                message: `Delete commission plan "${cs.name}"?`,
                                endpoint: `/api/admin/commissions/${cs.id}`,
                              })
                            }
                            className="px-2 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </form>
            </div>
          </div>
        )}

        {/* TAB: PLATFORM UPI & QR SETTINGS */}
        {effectiveActiveTab === 'upi-settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSavePlatformUpi}
              className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
            >
              <h2 className="text-base font-bold text-[#14213D]">Platform Commission UPI & Bank Configuration</h2>
              <p className="text-xs text-slate-500">
                Drivers use this UPI ID, QR code, and bank fallback inside their Commission Wallet modal when settling pending dues.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Platform UPI ID *</label>
                  <input
                    type="text"
                    required
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="ridemitra@upi"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Account Holder Name *</label>
                  <input
                    type="text"
                    required
                    value={accountHolderName}
                    onChange={(e) => setAccountHolderName(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Bank Name (Optional)</label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Bank Account Number</label>
                  <input
                    type="text"
                    value={bankAccountNumber}
                    onChange={(e) => setBankAccountNumber(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Bank IFSC</label>
                  <input
                    type="text"
                    value={bankIfsc}
                    onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Driver Payment Instructions</label>
                <textarea
                  rows={3}
                  value={paymentInstructions}
                  onChange={(e) => setPaymentInstructions(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingUpi}
                className="px-5 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {savingUpi ? 'Updating UPI QR...' : 'Save UPI & Regenerate QR'}
              </button>
            </form>

            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 flex flex-col items-center justify-center text-center space-y-3">
              <div className="text-sm font-bold text-[#14213D]">Live Platform UPI QR Preview</div>
              {qrPreviewUrl ? (
                <img
                  src={qrPreviewUrl}
                  alt="Platform UPI QR Code"
                  className="w-52 h-52 rounded-xl border border-slate-200 p-2 bg-white"
                />
              ) : (
                <div className="w-52 h-52 rounded-xl border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">
                  Save UPI ID to generate QR
                </div>
              )}
              <div className="font-mono font-bold text-sm text-[#14213D]">{upiId}</div>
              <div className="text-xs text-slate-500">{accountHolderName}</div>
            </div>

            {gatewayConfig && (
              <div className="lg:col-span-12 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#14213D]">
                      {gwName} Gateway Configuration ({gatewayConfig.configured ? 'Active' : 'Setup Needed'})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Rename how the payment gateway appears across Driver Hub, Passenger Hub &amp; Checkout. Credentials stay securely in the database.
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                      gatewayConfig.configured
                        ? 'bg-emerald-50 border-emerald-200 text-[#0B7A53]'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    {gatewayConfig.configured ? `${gwName} Active` : 'Not Configured'}
                  </span>
                </div>

                <form
                  onSubmit={handleSaveGatewayDisplayName}
                  className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-end gap-3"
                >
                  <div className="flex-1 space-y-1">
                    <label
                      htmlFor="gateway-display-name"
                      className="block text-xs font-bold text-[#14213D]"
                    >
                      Payment Gateway Display Name (Visible to Drivers &amp; Passengers)
                    </label>
                    <input
                      id="gateway-display-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      value={gatewayDisplayName}
                      onChange={(e) => setGatewayDisplayName(e.target.value)}
                      placeholder="e.g., Online Payment or RideMitra Pay"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#14213D]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingGatewayName}
                    className="h-10 px-5 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] disabled:opacity-60 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    {savingGatewayName ? 'Saving Name...' : 'Save Gateway Name'}
                  </button>
                </form>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                    <div className="text-slate-500">Environment</div>
                    <div className="font-bold uppercase text-[#14213D] mt-0.5">{gatewayConfig.environment}</div>
                  </div>
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                    <div className="text-slate-500">API Version</div>
                    <div className="font-mono font-bold text-[#14213D] mt-0.5">{gatewayConfig.apiVersion}</div>
                  </div>
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                    <div className="text-slate-500">App ID (Masked)</div>
                    <div className="font-mono font-bold text-[#14213D] mt-0.5">{gatewayConfig.appIdMasked || '—'}</div>
                  </div>
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                    <div className="text-slate-500">Secret Key (Masked)</div>
                    <div className="font-mono font-bold text-[#14213D] mt-0.5">{gatewayConfig.secretKeyMasked || '—'}</div>
                  </div>
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                    <div className="text-slate-500">Config Source</div>
                    <div className="font-semibold capitalize text-[#20A66A] mt-0.5">{gatewayConfig.source}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Cashfree API Keys & Settlement Mode (App ID & Secret Key / Payouts V2) */}
            <div className="lg:col-span-12 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#20A66A]" />
                    Cashfree API Keys &amp; Settlement Mode (App ID &amp; Secret Key / Payouts V2)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Works directly with your Cashfree Payment Gateway App ID &amp; Secret Key (PG Direct Settlement Mode). If you also activate Cashfree Payouts V2 later, paste your Payouts keys below for automated bank/UPI disbursements.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {payoutGatewayConfig?.configured && (
                    <button
                      type="button"
                      disabled={testingPayoutGateway}
                      onClick={handleClearPayoutGateway}
                      className="px-3 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      Clear Separate Payouts Keys
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={testingPayoutGateway}
                    onClick={handleTestPayoutGateway}
                    className="px-3 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#14213D] text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {testingPayoutGateway ? 'Testing...' : 'Test Connection'}
                  </button>
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                      payoutGatewayConfig?.payoutsMode === 'payouts_v2' ||
                      payoutGatewayConfig?.payoutsMode === 'pg_direct' ||
                      payoutGatewayConfig?.configured
                        ? 'bg-emerald-50 border-emerald-200 text-[#0B7A53]'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    {payoutGatewayConfig?.payoutsMode === 'payouts_v2' || payoutGatewayConfig?.configured
                      ? `Payouts V2 Auto-Transfer Live (${payoutGatewayConfig.environment.toUpperCase()})`
                      : payoutGatewayConfig?.payoutsMode === 'pg_direct'
                      ? `App ID & Secret Key Active (${payoutGatewayConfig.environment.toUpperCase()} · PG Direct)`
                      : 'Not Configured'}
                  </span>
                </div>
              </div>

              {payoutTestResult && (
                <div
                  className={`rounded-xl border p-3.5 text-xs flex items-start gap-2 ${
                    payoutTestResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-red-50 border-red-300 text-red-900'
                  }`}
                >
                  {payoutTestResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[#20A66A] shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <div>{payoutTestResult.message}</div>
                </div>
              )}

              {payoutGatewayConfig?.serverOutboundIp && (
                <div className="rounded-xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold">Server Outbound IP (for optional Cashfree Payouts IP Whitelist):</span>{' '}
                    <span className="font-mono font-extrabold bg-white px-2 py-0.5 rounded border border-sky-200">
                      {payoutGatewayConfig.serverOutboundIp}
                    </span>
                  </div>
                  <span className="text-[11px] text-sky-800">
                    PG Direct Settlement Mode requires zero IP whitelisting.
                  </span>
                </div>
              )}

              {/* autoComplete off: these are API credentials, not a login form —
                  without this Chrome autofills the admin email/password into them. */}
              <form onSubmit={handleSavePayoutGateway} autoComplete="off" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="cashfree-app-id" className="block text-xs font-semibold text-slate-600 mb-1">
                    Cashfree App ID / Client ID
                  </label>
                  <input
                    id="cashfree-app-id"
                    name="cashfree-app-id"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required={!payoutGatewayConfig?.clientIdMasked}
                    value={payoutClientIdInput}
                    onChange={(e) => setPayoutClientIdInput(e.target.value)}
                    placeholder={payoutGatewayConfig?.clientIdMasked || 'Cashfree App ID or Payouts Client ID'}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="cashfree-secret-key" className="block text-xs font-semibold text-slate-600 mb-1">
                    Cashfree Secret Key
                  </label>
                  <input
                    id="cashfree-secret-key"
                    name="cashfree-secret-key"
                    type="password"
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required={!payoutGatewayConfig?.secretKeyMasked}
                    value={payoutSecretKeyInput}
                    onChange={(e) => setPayoutSecretKeyInput(e.target.value)}
                    placeholder={payoutGatewayConfig?.secretKeyMasked || 'cfsk_ma_prod_...'}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Environment
                  </label>
                  <select
                    value={payoutEnvInput}
                    onChange={(e) => setPayoutEnvInput(e.target.value === 'sandbox' ? 'sandbox' : 'production')}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-[#14213D]"
                  >
                    <option value="production">Production (Real INR)</option>
                    <option value="sandbox">Sandbox (Test)</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={savingPayoutGateway}
                  className="h-10 px-4 rounded-xl bg-[#20A66A] hover:bg-[#198e59] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {savingPayoutGateway ? 'Verifying & Saving...' : 'Verify & Save Cashfree Keys'}
                </button>
              </form>

              {(payoutGatewayConfig?.clientIdMasked || payoutGatewayConfig?.secretKeyMasked) && (
                <p className="text-xs font-semibold text-[#0B7A53]">
                  ✓ Saved in database ({payoutGatewayConfig.source}). Masked keys above are your saved
                  keys — no need to re-enter. Paste new keys only to change them.
                </p>
              )}

              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 text-xs text-slate-600 space-y-1">
                <div className="font-bold text-[#14213D]">Supported Cashfree Settlement Modes:</div>
                <div><strong>1. PG Direct Settlement Mode (Active with App ID &amp; Secret Key):</strong> Collects passenger fares into your merchant bank account, syncs live Cashfree PG settlements &amp; UTRs, and supports 1-click Pay UPI + Bank NEFT UTR recording for Driver and Admin payouts.</div>
                <div><strong>2. Cashfree Payouts V2 Auto-Transfer (Optional):</strong> If you enable the Payouts product in Cashfree Merchant Dashboard later, paste your Payouts Client ID &amp; Secret above and whitelist the Server Outbound IP to automate bank/UPI transfers.</div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: DRIVERS VERIFICATION & MANAGEMENT */}
        {effectiveActiveTab === 'drivers' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#14213D]">
                Drivers &amp; Vehicles ({filteredDrivers.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={driverSearch}
                    onChange={(e) => setDriverSearch(e.target.value)}
                    placeholder="Search driver, licence, plate..."
                    className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 text-xs w-56"
                  />
                </div>
                <select
                  value={driverStatusFilter}
                  onChange={(e) => setDriverStatusFilter(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending Verification</option>
                  <option value="verified">Verified</option>
                  <option value="rejected">Rejected</option>
                  <option value="temporarily_restricted">Restricted</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4">Driver</th>
                    <th className="py-2 pr-4">Licence</th>
                    <th className="py-2 pr-4">Vehicle</th>
                    <th className="py-2 pr-4">Trips / Rating</th>
                    <th className="py-2 pr-4">Verification</th>
                    <th className="py-2 pr-4">Wallet Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDrivers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[#14213D]">{u.fullName}</div>
                        <div className="text-slate-500">{u.city} · {u.phone || u.email}</div>
                      </td>
                      <td className="py-3 pr-4 font-mono">{u.driverProfile?.licenseNumber}</td>
                      <td className="py-3 pr-4">
                        {u.vehicles?.[0] ? `${u.vehicles[0].makeModel} (${u.vehicles[0].registrationNumber})` : '—'}
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums">
                        {u.driverProfile?.totalTrips ?? 0} trips · {(((u.driverProfile?.ratingAvg ?? 480) as number) / 100).toFixed(2)}★
                      </td>
                      <td className="py-3 pr-4 capitalize font-semibold">
                        <span
                          className={
                            u.driverProfile?.licenseStatus === 'verified'
                              ? 'text-[#20A66A]'
                              : u.driverProfile?.licenseStatus === 'rejected'
                              ? 'text-red-600'
                              : 'text-amber-600'
                          }
                        >
                          {u.driverProfile?.licenseStatus}
                        </span>
                      </td>
                      <td className="py-3 pr-4 capitalize font-semibold">
                        {(u.driverProfile?.accountStatus || 'active').replace('_', ' ')}
                      </td>
                      <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenDriverLedger(u.driverProfile.id)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditDriver(u)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerifyDriver(u.driverProfile.id, 'verified')}
                          className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white font-semibold cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerifyDriver(u.driverProfile.id, 'rejected')}
                          className="px-2.5 py-1 rounded-lg border border-amber-200 text-amber-800 font-semibold cursor-pointer"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              title: 'Delete Driver Profile',
                              message: `Remove driver profile, vehicles, and published rides for ${u.fullName}? Their passenger account will remain.`,
                              endpoint: `/api/admin/drivers/${u.driverProfile.id}`,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredDrivers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        No drivers match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Submitted Verification Documents Queue */}
            <div className="pt-5 border-t border-slate-200 space-y-3">
              <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-[#20A66A]" />
                <span>Licence &amp; Vehicle Document Queue ({docVerifications.length})</span>
              </h3>
              {docVerifications.length === 0 ? (
                <p className="text-xs text-slate-500">No verification documents submitted yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4">Driver</th>
                        <th className="py-2 pr-4">Doc Type &amp; Number</th>
                        <th className="py-2 pr-4">Vehicle</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {docVerifications.map((doc) => (
                        <tr key={doc.id}>
                          <td className="py-2.5 pr-4">
                            <div className="font-semibold text-[#14213D]">{doc.driverName}</div>
                            <div className="text-[11px] text-slate-500">{doc.driverEmail}</div>
                          </td>
                          <td className="py-2.5 pr-4">
                            <div className="font-bold uppercase text-[#14213D]">{String(doc.docType).replace('_', ' ')}</div>
                            <div className="font-mono text-[11px] text-slate-600">{doc.docNumber}</div>
                            {doc.docUrl && (
                              <a
                                href={doc.docUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] text-blue-600 underline inline-flex items-center gap-0.5"
                              >
                                Scan <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </td>
                          <td className="py-2.5 pr-4">
                            {doc.vehicleModel} ({doc.registrationNumber})
                          </td>
                          <td className="py-2.5 pr-4 capitalize font-semibold">
                            <span
                              className={
                                doc.verificationStatus === 'verified'
                                  ? 'text-[#20A66A]'
                                  : doc.verificationStatus === 'rejected'
                                  ? 'text-red-600'
                                  : 'text-amber-600'
                              }
                            >
                              {doc.verificationStatus}
                            </span>
                          </td>
                          <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              disabled={verifyingDocId === doc.id}
                              onClick={() => handleVerifyDocument(doc.id, 'verified')}
                              className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white font-semibold cursor-pointer"
                            >
                              Verify
                            </button>
                            <button
                              type="button"
                              disabled={verifyingDocId === doc.id}
                              onClick={() => handleVerifyDocument(doc.id, 'rejected')}
                              className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer"
                            >
                              Reject
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: RIDE MANAGEMENT (VIEW, EDIT, APPROVE/COMPLETE/CANCEL, DELETE) */}
        {effectiveActiveTab === 'rides' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#14213D]">
                Trips &amp; Ride Management ({filteredRides.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={rideSearch}
                    onChange={(e) => setRideSearch(e.target.value)}
                    placeholder="Search corridor, driver, plate..."
                    className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 text-xs w-56"
                  />
                </div>
                <select
                  value={rideStatusFilter}
                  onChange={(e) => setRideStatusFilter(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                >
                  <option value="all">All Statuses</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4">Route &amp; Departure</th>
                    <th className="py-2 pr-4">Driver &amp; Vehicle</th>
                    <th className="py-2 pr-4">Seats</th>
                    <th className="py-2 pr-4">Seat Price</th>
                    <th className="py-2 pr-4">Commission Rule</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRides.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-[#14213D]">
                          {r.originCity} → {r.destinationCity}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {new Date(r.departureTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-[#14213D]">{r.driverName}</div>
                        <div className="text-slate-500">{r.vehicleModel} ({r.regNumber})</div>
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums">
                        {r.availableSeats}/{r.totalSeats}
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums font-semibold">{formatINR(r.pricePerSeatPaise)}</td>
                      <td className="py-3 pr-4 font-mono tabular-nums">
                        {r.commissionOverrideType
                          ? r.commissionOverrideType === 'fixed'
                            ? `Override: ${formatINR(r.commissionOverrideValue)} fixed`
                            : `Override: ${(r.commissionOverrideValue / 100).toFixed(1)}%`
                          : 'Global (10%)'}
                      </td>
                      <td className="py-3 pr-4 capitalize font-semibold">
                        <span
                          className={
                            r.status === 'completed'
                              ? 'text-[#20A66A]'
                              : r.status === 'cancelled'
                              ? 'text-red-600'
                              : r.status === 'active'
                              ? 'text-sky-700'
                              : 'text-[#14213D]'
                          }
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenViewRide(r.id)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditRide(r)}
                          className="px-2.5 py-1 rounded-lg bg-[#14213D] text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> Edit
                        </button>
                        {r.status === 'scheduled' && (
                          <button
                            type="button"
                            onClick={() => handleQuickRideStatus(r.id, 'active')}
                            className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white font-semibold cursor-pointer"
                          >
                            Approve/Activate
                          </button>
                        )}
                        {(r.status === 'scheduled' || r.status === 'active') && (
                          <button
                            type="button"
                            onClick={() => handleQuickRideStatus(r.id, 'completed')}
                            className="px-2.5 py-1 rounded-lg border border-[#20A66A] text-[#20A66A] font-semibold cursor-pointer"
                          >
                            Complete
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              title: 'Delete Trip',
                              message: `Permanently delete trip ${r.originCity} → ${r.destinationCity} and its associated bookings/commissions?`,
                              endpoint: `/api/admin/rides/${r.id}`,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredRides.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        No trips match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: BOOKINGS & CASHFREE PAYMENTS */}
        {(effectiveActiveTab === 'bookings' || effectiveActiveTab === 'reports') && (
          <div className="space-y-6">
            {effectiveActiveTab === 'reports' && commMgmt && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#14213D]">
                    {gwName} &amp; Trip Payment Records ({commMgmt.cashRides.length})
                  </h3>
                  <button
                    type="button"
                    onClick={handleDownloadAdminCsv}
                    className="px-3.5 py-1.5 rounded-lg bg-[#14213D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Export Report CSV
                  </button>
                </div>
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Corridor</th>
                      <th className="py-2 pr-4">Driver</th>
                      <th className="py-2 pr-4 text-right">Amount Paid</th>
                      <th className="py-2 pr-4 text-right">Driver Net (90%)</th>
                      <th className="py-2 pr-4 text-right">Platform Fee (10%)</th>
                      <th className="py-2">Payment Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {commMgmt.cashRides.map((cr) => (
                      <tr key={cr.id}>
                        <td className="py-2.5 pr-4 font-semibold text-[#14213D]">
                          {cr.originCity} → {cr.destinationCity}
                        </td>
                        <td className="py-2.5 pr-4">{cr.driverName}</td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                          {formatINR(cr.totalPayablePaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#20A66A]">
                          {formatINR(cr.driverNetPaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-bold">
                          {formatINR(cr.adminCommissionPaise)}
                        </td>
                        <td className="py-2.5 capitalize font-semibold">
                          {formatCashfreeStatusLabel(cr.paymentStatus, gwName)} ({cr.bookingStatus})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-[#14213D]">
                  All Bookings ({filteredBookings.length})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={bookingSearch}
                      onChange={(e) => setBookingSearch(e.target.value)}
                      placeholder="Search passenger, corridor..."
                      className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 text-xs w-52"
                    />
                  </div>
                  <select
                    value={bookingStatusFilter}
                    onChange={(e) => setBookingStatusFilter(e.target.value)}
                    className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                  >
                    <option value="all">All Statuses</option>
                    <option value="requested">Requested</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="completed">Completed</option>
                    <option value="rejected">Rejected</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Passenger</th>
                      <th className="py-2 pr-4">Corridor</th>
                      <th className="py-2 pr-4">Seats</th>
                      <th className="py-2 pr-4 text-right">Total</th>
                      <th className="py-2 pr-4 text-right">Commission</th>
                      <th className="py-2 pr-4 text-right">Driver Net</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBookings.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-semibold text-[#14213D]">{b.passengerName}</div>
                          <div className="text-[11px] text-slate-500">{b.passengerPhone || b.passengerEmail}</div>
                        </td>
                        <td className="py-2.5 pr-4">
                          {b.originCity} → {b.destinationCity}
                        </td>
                        <td className="py-2.5 pr-4 font-mono tabular-nums">{b.seatsBooked}</td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{formatINR(b.totalPayablePaise)}</td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#20A66A] font-semibold">
                          {formatINR(b.adminCommissionPaise)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{formatINR(b.driverNetPaise)}</td>
                        <td className="py-2.5 pr-4 capitalize">
                          <span className="font-semibold">{b.bookingStatus}</span> · {formatCashfreeStatusLabel(b.paymentStatus || '', gwName)}
                        </td>
                        <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleOpenViewBooking(b.id)}
                            className="px-2 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> View
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditBooking(b)}
                            className="px-2 py-1 rounded-lg bg-[#14213D] text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                          {b.bookingStatus === 'requested' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleQuickBookingStatus(b.id, 'confirmed')}
                                className="px-2 py-1 rounded-lg bg-[#20A66A] text-white font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickBookingStatus(b.id, 'rejected')}
                                className="px-2 py-1 rounded-lg border border-amber-200 text-amber-800 font-semibold cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Delete Booking',
                                message: `Permanently delete ${b.passengerName}'s booking on ${b.originCity} → ${b.destinationCity}?`,
                                endpoint: `/api/admin/bookings/${b.id}`,
                              })
                            }
                            className="px-2 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB: USERS / PASSENGERS (VIEW, EDIT, APPROVE, DELETE) */}
        {(effectiveActiveTab === 'users' || effectiveActiveTab === 'passengers') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#14213D]">
                {effectiveActiveTab === 'users' ? 'All Platform Users' : 'Passengers'} ({filteredUsers.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, email, phone, city..."
                    className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 text-xs w-56"
                  />
                </div>
                {effectiveActiveTab === 'users' && (
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value)}
                    className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                  >
                    <option value="all">All Roles</option>
                    <option value="user">Standard Users</option>
                    <option value="passenger">Passengers</option>
                    <option value="driver">Drivers</option>
                    <option value="admin">Admins</option>
                    <option value="super_admin">Super Admins</option>
                  </select>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4">Name &amp; Phone</th>
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">City</th>
                    <th className="py-2 pr-4">Access Role</th>
                    <th className="py-2 pr-4">Account Status</th>
                    <th className="py-2 pr-4">Email Verified</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === profile?.id;
                    const isPrimaryOwner = (u.email || '').toLowerCase() === 'basam.abhishek9@gmail.com';
                    const lockedGov = isSelf || isPrimaryOwner || updatingUserGovId === u.id;
                    const acctStatus = (u.accountStatus || 'active') as 'active' | 'suspended' | 'deactivated';
                    const roleSelectValue = u.teamRoleId
                      ? `team:${u.teamRoleId}`
                      : `base:${u.role || ((u.roles || []).includes('super_admin') ? 'super_admin' : 'user')}`;

                    return (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-semibold text-[#14213D]">
                            {u.fullName} {isSelf ? '(You)' : ''}
                          </div>
                          <div className="text-[11px] text-slate-500">{u.phone || 'No phone'}</div>
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">{u.email}</td>
                        <td className="py-2.5 pr-4">{u.city || '—'}</td>
                        <td className="py-2.5 pr-4">
                          {effectiveActiveTab === 'users' ? (
                            <select
                              aria-label={`Role for ${u.fullName}`}
                              disabled={lockedGov}
                              value={roleSelectValue}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val.startsWith('team:')) {
                                  handleAssignUserRole(u, { teamRoleId: val.slice(5) });
                                } else {
                                  handleAssignUserRole(u, { role: val.slice(5), teamRoleId: null });
                                }
                              }}
                              className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-[#14213D] disabled:opacity-60"
                            >
                              <option value="base:user">User</option>
                              <option value="base:passenger">Passenger</option>
                              <option value="base:driver">Driver</option>
                              <option value="base:admin">Admin</option>
                              <option value="base:super_admin">Super Admin</option>
                              {teamRolesList
                                .filter((tr) => tr.isActive)
                                .map((tr) => (
                                  <option key={tr.id} value={`team:${tr.id}`}>
                                    Team: {tr.name}
                                  </option>
                                ))}
                            </select>
                          ) : (
                            <span className="capitalize font-medium text-slate-700">
                              {u.teamRoleName || u.role || (u.roles || []).join(', ')}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold capitalize ${
                              acctStatus === 'active'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : acctStatus === 'suspended'
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : 'bg-rose-50 border-rose-200 text-rose-800'
                            }`}
                          >
                            {acctStatus}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4">
                          <span className={u.emailVerified ? 'text-[#20A66A] font-semibold' : 'text-amber-700 font-semibold'}>
                            {u.emailVerified ? 'Verified' : 'Pending'}
                          </span>
                        </td>
                        <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleOpenViewUser(u.id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> View
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditUser(u)}
                            className="px-2.5 py-1 rounded-lg bg-[#14213D] text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                          {!lockedGov && acctStatus === 'active' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleUpdateUserAccountStatus(u, 'suspended')}
                                className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 font-semibold cursor-pointer"
                              >
                                Suspend
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUpdateUserAccountStatus(u, 'deactivated')}
                                className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-semibold cursor-pointer"
                              >
                                Deactivate
                              </button>
                            </>
                          )}
                          {!lockedGov && acctStatus !== 'active' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateUserAccountStatus(u, 'active')}
                              className="px-2.5 py-1 rounded-lg bg-[#20A66A] text-white font-semibold cursor-pointer"
                            >
                              Activate
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isSelf || isPrimaryOwner}
                            onClick={() =>
                              setConfirmDelete({
                                title: 'Delete User Account',
                                message: `Permanently delete ${u.fullName} (${u.email}) and all associated rides, bookings, and records?`,
                                endpoint: `/api/admin/users/${u.id}`,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg border border-red-200 disabled:opacity-40 text-red-700 font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        No users match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: REVIEWS */}
        {effectiveActiveTab === 'reviews' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 divide-y divide-slate-100">
            {reviews.length === 0 && <div className="py-6 text-center text-xs text-slate-500">No reviews recorded yet.</div>}
            {reviews.map((rv) => (
              <div key={rv.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-semibold text-[#14213D]">
                    {rv.reviewerName} · {rv.originCity} → {rv.destinationCity}
                  </div>
                  <p className="text-slate-600 mt-1">{rv.comment || 'No comment text'}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono font-bold text-[#FFB703] mr-1">{rv.rating}/5 ★</span>
                  <button
                    type="button"
                    onClick={() => setEditReviewModal({ id: rv.id, rating: rv.rating, comment: rv.comment || '' })}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({
                        title: 'Delete Review',
                        message: `Delete this ${rv.rating}-star review by ${rv.reviewerName}?`,
                        endpoint: `/api/admin/reviews/${rv.id}`,
                      })
                    }
                    className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB: REFUNDS & CANCELLATIONS */}
        {effectiveActiveTab === 'refunds' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-[#20A66A]" />
                  <span>Cancellation Refunds ({refundList.length})</span>
                </h2>
                <p className="text-xs text-slate-500">
                  100% refund if cancelled 2+ hours before departure or by driver/admin; 75% refund within 2 hours.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadRefundsCsv}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-[#14213D] hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export Refunds CSV
              </button>
            </div>

            {refundList.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No cancellation refunds queued yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Passenger &amp; Corridor</th>
                      <th className="py-2 pr-4 text-right">Booking Total</th>
                      <th className="py-2 pr-4 text-right">Refund Amount</th>
                      <th className="py-2 pr-4">Method &amp; Reference</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {refundList.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-[#14213D]">{r.passengerName || 'Passenger'}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.originCity || ''} → {r.destinationCity || ''} · Booking #{r.bookingId.slice(0, 8)}
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums">
                          {r.totalPayablePaise ? formatINR(r.totalPayablePaise) : '—'}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono tabular-nums font-bold text-[#20A66A]">
                          {formatINR(r.amountPaise)}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[11px] text-slate-600">
                          <div>{r.refundMethod}</div>
                          <div>{r.refundReference || '—'}</div>
                        </td>
                        <td className="py-3 pr-4 capitalize font-semibold">
                          <span
                            className={
                              r.status === 'processed'
                                ? 'text-[#20A66A]'
                                : r.status === 'failed'
                                ? 'text-red-600'
                                : 'text-amber-600'
                            }
                          >
                            {r.status}
                          </span>
                        </td>
                        <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                          {r.status !== 'processed' && (
                            <>
                              <button
                                type="button"
                                disabled={processingRefundId === r.id}
                                onClick={() => handleProcessRefund(r.id, 'cashfree')}
                                className="px-2.5 py-1 rounded-lg bg-[#0B7A53] text-white font-semibold cursor-pointer"
                              >
                                Gateway Refund
                              </button>
                              <button
                                type="button"
                                disabled={processingRefundId === r.id}
                                onClick={() => handleProcessRefund(r.id, 'manual')}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer"
                              >
                                Mark Manual
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB: SOS & SAFETY INCIDENTS */}
        {effectiveActiveTab === 'sos-safety' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span>Emergency SOS Alerts ({sosAlerts.length})</span>
              </h2>
              {sosAlerts.length === 0 ? (
                <p className="text-xs text-slate-500">No active or historical SOS alerts.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {sosAlerts.map((a) => (
                    <div key={a.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[#14213D]">
                            {a.reporterName} ({a.reporterRole})
                          </span>
                          <span
                            className={`font-bold uppercase text-[11px] ${
                              a.status === 'resolved'
                                ? 'text-[#20A66A]'
                                : a.status === 'acknowledged'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                            }`}
                          >
                            {a.status}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {new Date(a.createdAt).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="text-slate-700">
                          {a.originCity && a.destinationCity ? `${a.originCity} → ${a.destinationCity} · ` : ''}
                          {a.notes || a.locationLabel || 'Emergency SOS triggered'}
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                          <span>Phone: {a.reporterPhone || a.reporterEmail}</span>
                          {a.lat !== null && a.lat !== undefined && a.lng !== null && a.lng !== undefined && (
                            <a
                              href={`https://maps.google.com/?q=${a.lat},${a.lng}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 underline font-mono inline-flex items-center gap-0.5"
                            >
                              GPS {a.lat.toFixed(4)}, {a.lng.toFixed(4)} <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {a.status === 'active' && (
                          <button
                            type="button"
                            disabled={updatingSosId === a.id}
                            onClick={() => handleUpdateSos(a.id, 'acknowledged', 'Trust & Safety team contacted caller')}
                            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer"
                          >
                            Acknowledge
                          </button>
                        )}
                        {a.status !== 'resolved' && (
                          <button
                            type="button"
                            disabled={updatingSosId === a.id}
                            onClick={() => handleUpdateSos(a.id, 'resolved', 'Incident resolved by Trust & Safety')}
                            className="px-3 py-1.5 rounded-lg bg-[#20A66A] text-white font-semibold cursor-pointer"
                          >
                            Mark Resolved
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: SUPPORT TICKETS */}
        {effectiveActiveTab === 'tickets' && (() => {
          const openCount = tickets.filter((t) => t.status === 'open').length;
          const inReviewCount = tickets.filter((t) => t.status === 'in_review').length;
          const resolvedCount = tickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length;
          const filteredTickets = tickets.filter((t) => {
            if (ticketStatusFilter !== 'all' && t.status !== ticketStatusFilter) return false;
            if (ticketCategoryFilter !== 'all' && t.category !== ticketCategoryFilter) return false;
            const q = ticketSearch.trim().toLowerCase();
            if (q) {
              const hay = `${t.subject || ''} ${t.description || ''} ${t.userName || ''} ${t.userEmail || ''} ${t.id || ''}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          return (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#14213D]">Technical Support &amp; Issue Resolution Queue</h2>
                    <p className="text-xs text-slate-500">
                      New tickets alert <strong className="font-mono">info@ridemitra.live</strong> &amp; <strong className="font-mono">admin@ridemitra.live</strong>. Resolving a ticket emails the user from <strong className="font-mono">info@ridemitra.live</strong>.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-semibold border border-amber-200">
                      Open: {openCount}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 font-semibold border border-blue-200">
                      In Review: {inReviewCount}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-semibold border border-emerald-200">
                      Resolved: {resolvedCount}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={ticketSearch}
                    onChange={(e) => setTicketSearch(e.target.value)}
                    placeholder="Search ticket subject, user name, email..."
                    className="h-9 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                  <select
                    value={ticketStatusFilter}
                    onChange={(e) => setTicketStatusFilter(e.target.value)}
                    className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                  >
                    <option value="all">All Statuses</option>
                    <option value="open">Open</option>
                    <option value="in_review">In Review</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                  <select
                    value={ticketCategoryFilter}
                    onChange={(e) => setTicketCategoryFilter(e.target.value)}
                    className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                  >
                    <option value="all">All Categories</option>
                    <option value="technical">Technical / App Issue</option>
                    <option value="payment">Online Payment</option>
                    <option value="refund">Refund Request</option>
                    <option value="safety">Safety Report</option>
                    <option value="driver_issue">Driver / Ride Concern</option>
                    <option value="general">General Support</option>
                  </select>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 divide-y divide-slate-100">
                {filteredTickets.length === 0 && (
                  <div className="py-6 text-center text-xs text-slate-500">No support tickets match the selected filters.</div>
                )}
                {filteredTickets.map((t) => (
                  <div key={t.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="font-bold text-[#14213D] flex flex-wrap items-center gap-2">
                        <span>{t.subject}</span>
                        <span className="font-mono text-[11px] font-normal text-slate-400">
                          #{String(t.id).slice(0, 8).toUpperCase()}
                        </span>
                      </div>
                      <div className="text-slate-500">
                        {t.userName} ({t.userEmail}) · Category: <strong className="capitalize">{t.category}</strong> · Priority: <strong className="capitalize">{t.priority}</strong>
                      </div>
                      <p className="text-slate-600">{t.description}</p>
                      {t.adminNotes && (
                        <p className="text-[11px] text-[#20A66A] font-semibold">Resolution Note: {t.adminNotes}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={t.status}
                        onChange={(e) => handleUpdateTicket(t.id, e.target.value)}
                        className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      >
                        <option value="open">Open</option>
                        <option value="in_review">In Review</option>
                        <option value="resolved">Resolved</option>
                        <option value="closed">Closed</option>
                      </select>
                      {t.status !== 'resolved' && t.status !== 'closed' && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditTicketModal({
                              id: t.id,
                              subject: t.subject,
                              userName: t.userName,
                              userEmail: t.userEmail,
                              status: 'resolved',
                              priority: t.priority,
                              adminNotes: t.adminNotes || '',
                              sendEmail: true,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[#20A66A] hover:bg-[#1a8d59] text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          <span>Resolve &amp; Email</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setEditTicketModal({
                            id: t.id,
                            subject: t.subject,
                            userName: t.userName,
                            userEmail: t.userEmail,
                            status: t.status,
                            priority: t.priority,
                            adminNotes: t.adminNotes || '',
                            sendEmail: true,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[#14213D] font-semibold cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({
                            title: 'Delete Support Ticket',
                            message: `Delete support ticket "${t.subject}"?`,
                            endpoint: `/api/admin/support-tickets/${t.id}`,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 font-semibold cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* TAB: NOTIFICATIONS & EMAIL BROADCAST */}
        {effectiveActiveTab === 'notifications' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-6">
              {/* Connect admin@ridemitra.live (GoDaddy Email & Office) & info@ridemitra.live (Google Workspace) */}
              <form
                onSubmit={handleSaveEmailConfig}
                className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#20A66A]" />
                      <span>Domain SMTP Setup (GoDaddy + Google Workspace)</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pre-configured from your DNS screenshots: <strong>admin@ridemitra.live</strong> via GoDaddy Email &amp; Office (<code className="font-mono">smtpout.secureserver.net</code>) and <strong>info@ridemitra.live</strong> via Google Workspace (<code className="font-mono">smtp.gmail.com</code>).
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                      emailStatus?.configured
                        ? 'bg-emerald-50 text-[#20A66A] border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {emailStatus?.configured ? 'SMTP Connected' : 'Password Needed'}
                  </span>
                </div>

                {/* Mailbox 1: admin@ridemitra.live (GoDaddy Email & Office) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#14213D]">
                        1. admin@ridemitra.live — GoDaddy Email &amp; Office (Trips, Admin &amp; Broadcasts)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        MX: <code className="font-mono">smtp.secureserver.net</code> · Outgoing SMTP: <code className="font-mono">smtpout.secureserver.net</code>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        emailStatus?.adminMailboxConfigured
                          ? 'bg-emerald-100 text-[#166534]'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {emailStatus?.adminMailboxConfigured ? 'Connected' : 'Enter Password'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'godaddy_secureserver' as const, label: 'GoDaddy Workspace (smtpout.secureserver.net)' },
                      { id: 'm365' as const, label: 'Microsoft 365 (smtp.office365.com)' },
                      { id: 'zoho_in' as const, label: 'Zoho India' },
                      { id: 'hostinger' as const, label: 'Hostinger' },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleApplyAdminPreset(p.id)}
                        className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:border-[#20A66A] text-[11px] font-semibold text-[#14213D] cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Admin SMTP Host</label>
                      <input
                        type="text"
                        required
                        value={smtpHostInput}
                        onChange={(e) => setSmtpHostInput(e.target.value)}
                        placeholder="smtpout.secureserver.net"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Port &amp; SSL</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          required
                          value={smtpPortInput}
                          onChange={(e) => {
                            setSmtpPortInput(e.target.value);
                            if (e.target.value === '465') setSmtpSecureInput(true);
                            if (e.target.value === '587') setSmtpSecureInput(false);
                          }}
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                        />
                        <label className="flex items-center gap-1 text-[11px] text-slate-600 shrink-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={smtpSecureInput}
                            onChange={(e) => setSmtpSecureInput(e.target.checked)}
                          />
                          <span>SSL</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Admin Mailbox Email</label>
                      <input
                        type="email"
                        required
                        value={smtpUserInput}
                        onChange={(e) => setSmtpUserInput(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        admin@ Password {emailStatus?.hasSmtpPass ? '(Saved)' : ''}
                      </label>
                      <input
                        type="password"
                        value={smtpPassInput}
                        onChange={(e) => setSmtpPassInput(e.target.value)}
                        placeholder={emailStatus?.hasSmtpPass ? 'Leave blank to keep saved password' : 'Enter GoDaddy email password'}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Mailbox 2: info@ridemitra.live (Google Workspace) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#14213D]">
                        2. info@ridemitra.live — Google Workspace (Support Tickets &amp; Resolutions)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        MX: <code className="font-mono">smtp.google.com</code> · Outgoing SMTP: <code className="font-mono">smtp.gmail.com:465</code> (Use a 16-char Google App Password)
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        emailStatus?.supportMailboxConfigured
                          ? 'bg-emerald-100 text-[#166534]'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {emailStatus?.supportMailboxConfigured ? 'Connected' : 'Enter App Password'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Support SMTP Host</label>
                      <input
                        type="text"
                        required
                        value={supportSmtpHostInput}
                        onChange={(e) => setSupportSmtpHostInput(e.target.value)}
                        placeholder="smtp.gmail.com"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Port &amp; SSL</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          required
                          value={supportSmtpPortInput}
                          onChange={(e) => {
                            setSupportSmtpPortInput(e.target.value);
                            if (e.target.value === '465') setSupportSmtpSecureInput(true);
                            if (e.target.value === '587') setSupportSmtpSecureInput(false);
                          }}
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                        />
                        <label className="flex items-center gap-1 text-[11px] text-slate-600 shrink-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={supportSmtpSecureInput}
                            onChange={(e) => setSupportSmtpSecureInput(e.target.checked)}
                          />
                          <span>SSL</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Support Mailbox Email</label>
                      <input
                        type="email"
                        required
                        value={supportSmtpUserInput}
                        onChange={(e) => setSupportSmtpUserInput(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        info@ Google App Password {emailStatus?.hasSupportPass ? '(Saved)' : ''}
                      </label>
                      <input
                        type="password"
                        value={supportSmtpPassInput}
                        onChange={(e) => setSupportSmtpPassInput(e.target.value)}
                        placeholder={emailStatus?.hasSupportPass ? 'Leave blank to keep saved password' : '16-char Google App Password'}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs"
                      />
                    </div>
                  </div>
                </div>

                {emailConfigFeedback && (
                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      emailConfigFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    {emailConfigFeedback.message}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingEmailConfig}
                  className="px-5 py-2.5 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingEmailConfig ? 'Verifying SMTP Connections...' : 'Verify & Connect Configured Mailboxes'}
                </button>
              </form>

              {/* Broadcast form */}
              <form
                onSubmit={handleBroadcast}
                className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
              >
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-[#14213D]">
                    Email &amp; In-App Broadcast to All Users
                  </h2>
                  <p className="text-xs text-slate-500">
                    Send platform updates to all active RideMitra riders &amp; drivers via in-app notification and official domain email (<strong>{emailStatus?.adminEmail || 'admin@ridemitra.live'}</strong>).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Update Subject / Title</label>
                  <input
                    type="text"
                    required
                    value={bcTitle}
                    onChange={(e) => setBcTitle(e.target.value)}
                    placeholder="e.g. RideMitra Live Pan-India Launch & New Highway Corridors"
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Message Body</label>
                  <textarea
                    rows={4}
                    required
                    value={bcBody}
                    onChange={(e) => setBcBody(e.target.value)}
                    placeholder="Write your announcement or service update for all RideMitra users..."
                    className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-xs font-medium text-[#14213D] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={bcSendEmail}
                    onChange={(e) => setBcSendEmail(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[#20A66A]"
                  />
                  <span>
                    Also email all active registered users from{' '}
                    <strong className="font-mono">{emailStatus?.adminEmail || 'admin@ridemitra.live'}</strong>
                  </span>
                </label>

                {broadcastResult && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 space-y-1">
                    <div className="font-bold">Broadcast Dispatched</div>
                    <div>In-app alerts delivered: {broadcastResult.sentCount}</div>
                    <div>
                      Email recipients matched: {broadcastResult.totalEmailRecipients} · Emails sent:{' '}
                      <strong>{broadcastResult.emailedCount}</strong>
                      {broadcastResult.emailFailedCount > 0 ? ` · Failed: ${broadcastResult.emailFailedCount}` : ''}
                    </div>
                    {!broadcastResult.mailConfigured && (
                      <div className="text-amber-800 pt-1">
                        Note: Domain SMTP credentials are not connected yet, so only in-app notifications were created.
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={sendingBroadcast}
                  className="px-5 py-2.5 rounded-xl bg-[#14213D] hover:bg-[#1e2f54] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {sendingBroadcast ? 'Sending Update...' : 'Send Update to All Users'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <h3 className="text-sm font-bold text-[#14213D]">
                Domain &amp; Support Mailbox Routing Status
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-2.5 flex justify-between gap-2">
                  <span className="text-slate-600">Purchased Domain</span>
                  <span className="font-mono font-semibold text-[#14213D]">
                    {emailStatus?.domain || 'ridemitra.live'}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between gap-2">
                  <span className="text-slate-600">admin@ridemitra.live (GoDaddy)</span>
                  <span className={`font-mono font-semibold ${emailStatus?.adminMailboxConfigured ? 'text-[#20A66A]' : 'text-amber-700'}`}>
                    {emailStatus?.smtpHost || 'smtpout.secureserver.net'} · {emailStatus?.adminMailboxConfigured ? 'Connected' : 'Password Needed'}
                  </span>
                </div>
                <div className="py-2.5 flex justify-between gap-2">
                  <span className="text-slate-600">info@ridemitra.live (Google)</span>
                  <span className={`font-mono font-semibold ${emailStatus?.supportMailboxConfigured ? 'text-[#20A66A]' : 'text-amber-700'}`}>
                    {emailStatus?.supportSmtpHost || 'smtp.gmail.com'} · {emailStatus?.supportMailboxConfigured ? 'Connected' : 'App Password Needed'}
                  </span>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 space-y-1.5">
                <div className="font-semibold text-[#14213D]">Active Automated Email Workflows:</div>
                <ul className="list-disc pl-4 space-y-1">
                  <li><strong>Trip Created:</strong> Full trip details emailed to <strong>admin@ridemitra.live</strong> &amp; the Driver</li>
                  <li><strong>Trip Updated / Started / Completed / Cancelled / Onboarded / Dropped Off:</strong> Updated respective trip emails sent to <strong>Driver</strong>, <strong>Passenger(s)</strong> &amp; <strong>Admin</strong></li>
                  <li><strong>Support Tickets &amp; Contact Form:</strong> Alerts sent to <strong>info@</strong> &amp; <strong>admin@ridemitra.live</strong> + user receipt</li>
                  <li><strong>Ticket Resolutions:</strong> Resolution notes emailed to user from <strong>info@ridemitra.live</strong></li>
                </ul>
              </div>

              <div className="space-y-2.5 pt-1 border-t border-slate-100">
                <label className="block text-xs font-semibold text-slate-600">Send Verification Test Email</label>
                <div className="flex gap-2">
                  <select
                    value={testMailbox}
                    onChange={(e) => {
                      const next = e.target.value === 'admin' ? 'admin' : 'info';
                      setTestMailbox(next);
                      if (testEmailTo === 'admin@ridemitra.live' || testEmailTo === 'info@ridemitra.live') {
                        setTestEmailTo(next === 'info' ? 'info@ridemitra.live' : 'admin@ridemitra.live');
                      }
                    }}
                    className="h-10 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-mono font-semibold"
                  >
                    <option value="info">From info@</option>
                    <option value="admin">From admin@</option>
                  </select>
                  <input
                    type="email"
                    value={testEmailTo}
                    onChange={(e) => setTestEmailTo(e.target.value)}
                    placeholder="recipient@example.com"
                    className="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                  <button
                    type="button"
                    disabled={sendingTestEmail}
                    onClick={handleSendTestEmail}
                    className="h-10 px-3.5 rounded-xl bg-[#20A66A] hover:bg-[#1a8d59] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    {sendingTestEmail ? 'Testing...' : 'Test Mail'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: SYSTEM SAFEGUARDS */}
        {effectiveActiveTab === 'settings' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4 text-sm">
            <h2 className="text-base font-bold text-[#14213D]">Platform Configuration & Safeguards</h2>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">Service Region &amp; Coverage</span>
                <span className="font-semibold text-[#14213D]">Pan-India · All States &amp; Union Territories</span>
              </div>
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">Official Domain &amp; Support Mailboxes</span>
                <span className="font-mono font-semibold text-[#14213D]">
                  {emailStatus?.domain || 'ridemitra.live'} · {emailStatus?.infoEmail || 'info@ridemitra.live'} · {emailStatus?.adminEmail || 'admin@ridemitra.live'}
                </span>
              </div>
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">Currency & Monetary Precision</span>
                <span className="font-mono font-semibold text-[#14213D]">INR (₹) — Integer Paise</span>
              </div>
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">Standard Commission Policy</span>
                <span className="font-semibold text-[#20A66A]">10% on Completed Rides (₹0 on Cancelled)</span>
              </div>
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">Compliance Auto-Restriction Threshold</span>
                <span className="font-semibold text-[#14213D]">2 Unpaid Completed Rides</span>
              </div>
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">Payment Gateway Mode</span>
                <span className="font-semibold text-[#20A66A]">{gwName} (v{gatewayConfig?.apiVersion || '2025-01-01'})</span>
              </div>
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">Driver Payout &amp; Commission Settlement</span>
                <span className="font-semibold text-[#20A66A]">10% per-person fee · 90% Driver Bank Release + EOD Sweep</span>
              </div>
              <div className="py-3 flex justify-between">
                <span className="text-slate-600">PostgreSQL Overbooking &amp; Settlement Lock</span>
                <span className="font-semibold text-[#20A66A]">Transactional FOR UPDATE Active</span>
              </div>
            </div>
          </div>
        )}

        {/* TAB: AUDIT LOGS */}
        {effectiveActiveTab === 'audit' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4">Timestamp</th>
                  <th className="py-2 pr-4">Actor</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Entity</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pr-4">{log.actorEmail} ({log.actorRole})</td>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-[#14213D]">{log.action}</td>
                    <td className="py-2.5 pr-4">{log.entityType}</td>
                    <td className="py-2.5 font-mono text-slate-600 max-w-xs truncate">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {loading && !overview && (
          <div className="text-xs text-slate-500">Loading Super Admin console metrics...</div>
        )}
      </main>

      {/* Settlement Screenshot Inspection & Review Modal */}
      {inspectSettlement && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">
                  UPI Settlement Proof — {inspectSettlement.driverName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">
                  UTR: {inspectSettlement.utrNumber} · Amount: {formatINR(inspectSettlement.amountPaise)} ·{' '}
                  {inspectSettlement.rideCount} ride(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectSettlement(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-center">
              <img
                src={inspectSettlement.screenshotDataUrl}
                alt={`UPI payment proof ${inspectSettlement.utrNumber}`}
                className="max-h-80 rounded-lg object-contain"
              />
            </div>

            {inspectSettlement.status === 'payment_verification' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Admin Verification Notes (required on rejection)
                  </label>
                  <input
                    type="text"
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="e.g. Verified against SBI bank statement or invalid UTR"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={reviewingId === inspectSettlement.id}
                    onClick={() => handleReviewSettlement(inspectSettlement.id, 'reject')}
                    className="px-4 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold cursor-pointer"
                  >
                    Reject Proof
                  </button>
                  <button
                    type="button"
                    disabled={reviewingId === inspectSettlement.id}
                    onClick={() => handleReviewSettlement(inspectSettlement.id, 'approve')}
                    className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-bold cursor-pointer"
                  >
                    Approve & Restore Driver
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">
                Status: <strong className="capitalize">{inspectSettlement.status}</strong> ·{' '}
                {inspectSettlement.adminNotes || 'Reviewed'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Driver Full Commission Ledger Modal */}
      {driverLedgerModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">
                  Driver Commission Ledger — {driverLedgerModal.driver.fullName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Status: {(driverLedgerModal.driver.accountStatus || 'active').replace('_', ' ')} · Unpaid Rides:{' '}
                  {driverLedgerModal.driver.unpaidCompletedRidesCount} · Pending:{' '}
                  {formatINR(driverLedgerModal.driver.pendingCommissionPaise)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDriverLedgerModal(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4">Corridor</th>
                    <th className="py-2 pr-4">Passenger Pay</th>
                    <th className="py-2 pr-4 text-right">Trip Value</th>
                    <th className="py-2 pr-4 text-right">Commission</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2">UTR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {driverLedgerModal.commissions.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 pr-4">{c.originCity} → {c.destinationCity}</td>
                      <td className="py-2 pr-4 capitalize">{(c.bookingPaymentStatus || '').replace('_', ' ')}</td>
                      <td className="py-2 pr-4 text-right font-mono tabular-nums">{formatINR(c.commissionableAmountPaise)}</td>
                      <td className="py-2 pr-4 text-right font-mono tabular-nums font-bold">{formatINR(c.adminCommissionPaise)}</td>
                      <td className="py-2 pr-4 capitalize font-semibold">{c.status}</td>
                      <td className="py-2 font-mono">{c.paymentReference || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Manual Ledger Status Override Modal */}
      {ledgerOverrideItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveLedgerOverride}
            className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-base font-bold text-[#14213D]">
              Modify Commission Entry ({ledgerOverrideItem.originCity} → {ledgerOverrideItem.destinationCity})
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">New Commission Status</label>
              <select
                value={ledgerNewStatus}
                onChange={(e) => setLedgerNewStatus(e.target.value as 'pending' | 'paid' | 'reversed')}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
              >
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="reversed">Reversed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">UTR / Reference (Optional)</label>
              <input
                type="text"
                value={ledgerRefInput}
                onChange={(e) => setLedgerRefInput(e.target.value.toUpperCase())}
                placeholder="UTR / Reference ID"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Mandatory Audit Reason *</label>
              <input
                type="text"
                required
                value={ledgerReason}
                onChange={(e) => setLedgerReason(e.target.value)}
                placeholder="Reason for manual financial override"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLedgerOverrideItem(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
              >
                Apply & Log Audit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ride Commission Override Modal */}
      {overrideRide && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveOverride}
            className="bg-white rounded-2xl border border-slate-200 p-6 w-full max-w-md space-y-4"
          >
            <h3 className="text-base font-bold text-[#14213D]">
              Ride Commission Override: {overrideRide.originCity} → {overrideRide.destinationCity}
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Override Mode</label>
              <select
                value={ovType}
                onChange={(e) => setOvType(e.target.value as 'none' | 'fixed' | 'percentage')}
                className="w-full h-11 px-3 rounded-xl border border-slate-200 bg-white text-sm"
              >
                <option value="none">Use Global Default</option>
                <option value="fixed">Fixed ₹ Amount</option>
                <option value="percentage">Percentage %</option>
              </select>
            </div>
            {ovType === 'fixed' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Fixed Commission (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={ovFixedInr}
                  onChange={(e) => setOvFixedInr(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
            )}
            {ovType === 'percentage' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Percentage (%)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={0.5}
                  value={ovPct}
                  onChange={(e) => setOvPct(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
            )}
              <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOverrideRide(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer"
              >
                Apply Override
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VIEW USER DETAILS MODAL */}
      {viewUserDetail && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">{viewUserDetail.fullName}</h3>
                <p className="text-xs text-slate-500">
                  {viewUserDetail.email} · {viewUserDetail.phone || 'No phone'} · {viewUserDetail.city}, {viewUserDetail.state}
                </p>
              </div>
              <button type="button" onClick={() => setViewUserDetail(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Roles</div>
                <div className="font-semibold text-[#14213D] capitalize mt-0.5">{(viewUserDetail.roles || []).join(', ')}</div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Mobile / Email</div>
                <div className="font-semibold text-[#14213D] mt-0.5">
                  {viewUserDetail.mobileVerified ? 'Mobile OK' : 'Mobile Pending'} · {viewUserDetail.emailVerified ? 'Email OK' : 'Pending'}
                </div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Account Type</div>
                <div className="font-semibold text-[#14213D] mt-0.5">{viewUserDetail.isDemo ? 'Demo' : 'Live'}</div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Emergency Contact</div>
                <div className="font-semibold text-[#14213D] mt-0.5 truncate">
                  {viewUserDetail.emergencyContactName || '—'} ({viewUserDetail.emergencyContactPhone || '—'})
                </div>
              </div>
            </div>

            {viewUserDetail.driverProfile && (
              <div className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="font-bold text-[#14213D]">Driver &amp; Vehicle Profile</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div>Licence: <span className="font-mono font-semibold">{viewUserDetail.driverProfile.licenseNumber}</span></div>
                  <div>Status: <span className="capitalize font-semibold">{viewUserDetail.driverProfile.licenseStatus}</span></div>
                  <div>Wallet: <span className="capitalize font-semibold">{viewUserDetail.driverProfile.accountStatus.replace('_', ' ')}</span></div>
                  <div>Pending Commission: <span className="font-mono font-bold text-amber-700">{formatINR(viewUserDetail.driverProfile.pendingCommissionPaise)}</span></div>
                  <div>Paid Commission: <span className="font-mono font-bold text-[#20A66A]">{formatINR(viewUserDetail.driverProfile.paidCommissionPaise)}</span></div>
                  <div>Unpaid Rides: <span className="font-mono font-semibold">{viewUserDetail.driverProfile.unpaidCompletedRidesCount} / 2</span></div>
                </div>
                {viewUserDetail.vehicles?.map((v: any) => (
                  <div key={v.id} className="pt-2 border-t border-slate-100 text-slate-600">
                    Vehicle: <strong className="text-[#14213D]">{v.makeModel}</strong> · Plate: <span className="font-mono">{v.registrationNumber}</span> · {v.seatCapacity} seats · {v.verificationStatus}
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                <div className="font-bold text-[#14213D]">Recent Published Rides ({viewUserDetail.rides?.length || 0})</div>
                {(viewUserDetail.rides || []).slice(0, 5).map((r: any) => (
                  <div key={r.id} className="flex justify-between py-1 border-b border-slate-100 last:border-0">
                    <span>{r.originCity} → {r.destinationCity}</span>
                    <span className="capitalize font-semibold">{r.status}</span>
                  </div>
                ))}
                {(viewUserDetail.rides || []).length === 0 && <div className="text-slate-400">None</div>}
              </div>
              <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                <div className="font-bold text-[#14213D]">Recent Bookings ({viewUserDetail.bookings?.length || 0})</div>
                {(viewUserDetail.bookings || []).slice(0, 5).map((b: any) => (
                  <div key={b.id} className="flex justify-between py-1 border-b border-slate-100 last:border-0">
                    <span>{b.originCity} → {b.destinationCity}</span>
                    <span className="capitalize font-semibold">{b.bookingStatus}</span>
                  </div>
                ))}
                {(viewUserDetail.bookings || []).length === 0 && <div className="text-slate-400">None</div>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editUserModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveUserEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">Edit User: {editUserModal.fullName}</h3>
                <p className="text-xs text-slate-500">{editUserModal.email}</p>
              </div>
              <button type="button" onClick={() => setEditUserModal(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={editUserModal.fullName}
                  onChange={(e) => setEditUserModal({ ...editUserModal, fullName: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Phone</label>
                <input
                  type="text"
                  value={editUserModal.phone}
                  onChange={(e) => setEditUserModal({ ...editUserModal, phone: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <LocationInput
                  compact
                  label="City"
                  placeholder="Select city in India"
                  value={editUserModal.city}
                  onChange={(val) => setEditUserModal({ ...editUserModal, city: val })}
                  onSelectLocation={(loc) => setEditUserModal({ ...editUserModal, city: loc.city })}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">State</label>
                <input
                  type="text"
                  value={editUserModal.state}
                  onChange={(e) => setEditUserModal({ ...editUserModal, state: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Emergency Contact Name</label>
                <input
                  type="text"
                  value={editUserModal.emergencyContactName}
                  onChange={(e) => setEditUserModal({ ...editUserModal, emergencyContactName: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Emergency Contact Phone</label>
                <input
                  type="text"
                  value={editUserModal.emergencyContactPhone}
                  onChange={(e) => setEditUserModal({ ...editUserModal, emergencyContactPhone: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-semibold text-slate-600 mb-1">Bio / Notes</label>
              <textarea
                rows={2}
                value={editUserModal.bio}
                onChange={(e) => setEditUserModal({ ...editUserModal, bio: e.target.value })}
                className="w-full p-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-semibold text-[#14213D]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editUserModal.mobileVerified}
                  onChange={(e) => setEditUserModal({ ...editUserModal, mobileVerified: e.target.checked })}
                  className="accent-[#20A66A] w-4 h-4"
                />
                Mobile Verified
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editUserModal.emailVerified}
                  onChange={(e) => setEditUserModal({ ...editUserModal, emailVerified: e.target.checked })}
                  className="accent-[#20A66A] w-4 h-4"
                />
                Email Verified
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editUserModal.isDemo}
                  onChange={(e) => setEditUserModal({ ...editUserModal, isDemo: e.target.checked })}
                  className="accent-[#20A66A] w-4 h-4"
                />
                Demo Account Flag
              </label>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 space-y-2 text-xs">
              <div className="font-bold text-[#14213D]">User Roles</div>
              <div className="flex flex-wrap gap-4">
                {(['passenger', 'driver', 'super_admin'] as const).map((role) => {
                  const checked = editUserModal.roles.includes(role);
                  return (
                    <label key={role} className="inline-flex items-center gap-2 capitalize cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...editUserModal.roles, role]))
                            : editUserModal.roles.filter((r: string) => r !== role);
                          setEditUserModal({ ...editUserModal, roles: next });
                        }}
                        className="accent-[#20A66A] w-4 h-4"
                      />
                      {role.replace('_', ' ')}
                    </label>
                  );
                })}
              </div>
            </div>

            {(editUserModal.hasDriver || editUserModal.roles.includes('driver')) && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-3 text-xs">
                <div className="font-bold text-[#14213D]">Driver &amp; Vehicle Details</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Licence Number</label>
                    <input
                      type="text"
                      value={editUserModal.licenseNumber}
                      onChange={(e) => setEditUserModal({ ...editUserModal, licenseNumber: e.target.value.toUpperCase() })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Licence Status</label>
                    <select
                      value={editUserModal.licenseStatus}
                      onChange={(e) => setEditUserModal({ ...editUserModal, licenseStatus: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="pending">Pending</option>
                      <option value="verified">Verified</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Account Status</label>
                    <select
                      value={editUserModal.accountStatus}
                      onChange={(e) => setEditUserModal({ ...editUserModal, accountStatus: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="active">Active</option>
                      <option value="payment_pending">Payment Pending</option>
                      <option value="temporarily_restricted">Temporarily Restricted</option>
                      <option value="payment_verification">Payment Verification</option>
                    </select>
                  </div>
                </div>
                {editUserModal.vehicleId && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Vehicle Model</label>
                      <input
                        type="text"
                        value={editUserModal.makeModel}
                        onChange={(e) => setEditUserModal({ ...editUserModal, makeModel: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Registration Plate</label>
                      <input
                        type="text"
                        value={editUserModal.registrationNumber}
                        onChange={(e) => setEditUserModal({ ...editUserModal, registrationNumber: e.target.value.toUpperCase() })}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-1">Vehicle Verification</label>
                      <select
                        value={editUserModal.verificationStatus}
                        onChange={(e) => setEditUserModal({ ...editUserModal, verificationStatus: e.target.value })}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="pending">Pending</option>
                        <option value="verified">Verified</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditUserModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingUser} className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer">
                {savingUser ? 'Saving...' : 'Save User Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT DRIVER & VEHICLE MODAL */}
      {editDriverModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveDriverEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-[#14213D]">Edit Driver: {editDriverModal.fullName}</h3>
              <button type="button" onClick={() => setEditDriverModal(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Driver Name</label>
                <input
                  type="text"
                  required
                  value={editDriverModal.fullName}
                  onChange={(e) => setEditDriverModal({ ...editDriverModal, fullName: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Phone</label>
                <input
                  type="text"
                  value={editDriverModal.phone}
                  onChange={(e) => setEditDriverModal({ ...editDriverModal, phone: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <LocationInput
                  compact
                  label="City"
                  placeholder="Select city in India"
                  value={editDriverModal.city}
                  onChange={(val) => setEditDriverModal({ ...editDriverModal, city: val })}
                  onSelectLocation={(loc) => setEditDriverModal({ ...editDriverModal, city: loc.city })}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Licence Number</label>
                <input
                  type="text"
                  value={editDriverModal.licenseNumber}
                  onChange={(e) => setEditDriverModal({ ...editDriverModal, licenseNumber: e.target.value.toUpperCase() })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Verification Status</label>
                <select
                  value={editDriverModal.licenseStatus}
                  onChange={(e) => setEditDriverModal({ ...editDriverModal, licenseStatus: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="pending">Pending</option>
                  <option value="verified">Verified</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Aadhaar Last 4</label>
                <input
                  type="text"
                  maxLength={4}
                  value={editDriverModal.aadhaarLast4}
                  onChange={(e) => setEditDriverModal({ ...editDriverModal, aadhaarLast4: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Account / Wallet Status</label>
                <select
                  value={editDriverModal.accountStatus}
                  onChange={(e) => setEditDriverModal({ ...editDriverModal, accountStatus: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="active">Active</option>
                  <option value="payment_pending">Payment Pending</option>
                  <option value="temporarily_restricted">Temporarily Restricted</option>
                  <option value="payment_verification">Payment Verification</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">Restriction Reason (if restricted)</label>
                <input
                  type="text"
                  value={editDriverModal.restrictionReason}
                  onChange={(e) => setEditDriverModal({ ...editDriverModal, restrictionReason: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            {editDriverModal.vehicleId && (
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-3 text-xs">
                <div className="font-bold text-[#14213D]">Primary Vehicle Details</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Make &amp; Model</label>
                    <input
                      type="text"
                      value={editDriverModal.makeModel}
                      onChange={(e) => setEditDriverModal({ ...editDriverModal, makeModel: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Registration Plate</label>
                    <input
                      type="text"
                      value={editDriverModal.registrationNumber}
                      onChange={(e) => setEditDriverModal({ ...editDriverModal, registrationNumber: e.target.value.toUpperCase() })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Type</label>
                    <select
                      value={editDriverModal.vehicleType}
                      onChange={(e) => setEditDriverModal({ ...editDriverModal, vehicleType: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="hatchback">Hatchback</option>
                      <option value="sedan">Sedan</option>
                      <option value="suv">SUV</option>
                      <option value="mpv">MPV</option>
                      <option value="ev">EV</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Color</label>
                    <input
                      type="text"
                      value={editDriverModal.color}
                      onChange={(e) => setEditDriverModal({ ...editDriverModal, color: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Seat Capacity</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={editDriverModal.seatCapacity}
                      onChange={(e) => setEditDriverModal({ ...editDriverModal, seatCapacity: Number(e.target.value) })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">Vehicle Status</label>
                    <select
                      value={editDriverModal.verificationStatus}
                      onChange={(e) => setEditDriverModal({ ...editDriverModal, verificationStatus: e.target.value })}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="pending">Pending</option>
                      <option value="verified">Verified</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditDriverModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingDriver} className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer">
                {savingDriver ? 'Saving...' : 'Save Driver'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VIEW TRIP / RIDE DETAILS MODAL */}
      {viewRideDetail && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">
                  {viewRideDetail.originCity} → {viewRideDetail.destinationCity}
                </h3>
                <p className="text-xs text-slate-500">
                  Driver: {viewRideDetail.driverName} ({viewRideDetail.driverPhone || viewRideDetail.driverEmail}) · {viewRideDetail.vehicle?.makeModel} ({viewRideDetail.vehicle?.registrationNumber})
                </p>
              </div>
              <button type="button" onClick={() => setViewRideDetail(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Status</div>
                <div className="font-bold capitalize text-[#14213D] mt-0.5">{viewRideDetail.status}</div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Fare / Seat</div>
                <div className="font-mono font-bold text-[#20A66A] mt-0.5">{formatINR(viewRideDetail.pricePerSeatPaise)}</div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Seats</div>
                <div className="font-mono font-bold text-[#14213D] mt-0.5">{viewRideDetail.availableSeats}/{viewRideDetail.totalSeats}</div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Distance / Duration</div>
                <div className="font-mono font-bold text-[#14213D] mt-0.5">{viewRideDetail.distanceKm} km · {viewRideDetail.durationMinutes}m</div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
              <div><strong>Pickup:</strong> {viewRideDetail.originAddress}</div>
              <div><strong>Drop-off:</strong> {viewRideDetail.destinationAddress}</div>
              <div><strong>Departure:</strong> {new Date(viewRideDetail.departureTime).toLocaleString('en-IN')}</div>
              <div><strong>Preferences:</strong> {viewRideDetail.luggageAllowance} · {viewRideDetail.musicPreference} · {viewRideDetail.instantBook ? 'Instant Book' : 'Manual Approval'}</div>
              {viewRideDetail.instructions && <div><strong>Notes:</strong> {viewRideDetail.instructions}</div>}
            </div>

            <div className="rounded-xl border border-slate-200 p-3 text-xs space-y-2">
              <div className="font-bold text-[#14213D]">Bookings on this Trip ({viewRideDetail.bookings?.length || 0})</div>
              {(viewRideDetail.bookings || []).length === 0 ? (
                <div className="text-slate-400">No passenger bookings yet.</div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {viewRideDetail.bookings.map((b: any) => (
                    <div key={b.id} className="py-1.5 flex justify-between">
                      <span>{b.passengerName} ({b.seatsBooked} seat) · {b.paymentMethod.toUpperCase()}</span>
                      <span className="font-mono">{formatINR(b.totalPayablePaise)} · <strong className="capitalize">{b.bookingStatus}</strong></span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* EDIT TRIP / RIDE MODAL */}
      {editRideModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveRideEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-[#14213D]">
                Edit Trip: {editRideModal.originCity} → {editRideModal.destinationCity}
              </h3>
              <button type="button" onClick={() => setEditRideModal(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <LocationInput
                  compact
                  required
                  label="Origin City *"
                  placeholder="Select origin city"
                  value={editRideModal.originCity}
                  onChange={(val) => setEditRideModal({ ...editRideModal, originCity: val })}
                  onSelectLocation={(loc) =>
                    setEditRideModal({
                      ...editRideModal,
                      originCity: loc.city,
                      originAddress: loc.address || editRideModal.originAddress,
                    })
                  }
                />
              </div>
              <div>
                <LocationInput
                  compact
                  required
                  label="Destination City *"
                  placeholder="Select destination city"
                  value={editRideModal.destinationCity}
                  onChange={(val) => setEditRideModal({ ...editRideModal, destinationCity: val })}
                  onSelectLocation={(loc) =>
                    setEditRideModal({
                      ...editRideModal,
                      destinationCity: loc.city,
                      destinationAddress: loc.address || editRideModal.destinationAddress,
                    })
                  }
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Origin Pickup Address</label>
                <input
                  type="text"
                  value={editRideModal.originAddress}
                  onChange={(e) => setEditRideModal({ ...editRideModal, originAddress: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Destination Drop Address</label>
                <input
                  type="text"
                  value={editRideModal.destinationAddress}
                  onChange={(e) => setEditRideModal({ ...editRideModal, destinationAddress: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Departure Date &amp; Time</label>
                <input
                  type="datetime-local"
                  value={editRideModal.departureTime}
                  onChange={(e) => setEditRideModal({ ...editRideModal, departureTime: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Trip Status</label>
                <select
                  value={editRideModal.status}
                  onChange={(e) => setEditRideModal({ ...editRideModal, status: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm font-semibold"
                >
                  <option value="scheduled">Scheduled</option>
                  <option value="active">Active</option>
                  <option value="completed">Completed (Calculates 10% Commission)</option>
                  <option value="cancelled">Cancelled (₹0 Commission)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Price / Seat (₹)</label>
                <input
                  type="number"
                  min={10}
                  value={editRideModal.pricePerSeatInr}
                  onChange={(e) => setEditRideModal({ ...editRideModal, pricePerSeatInr: Number(e.target.value) })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Total Seats</label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={editRideModal.totalSeats}
                  onChange={(e) => setEditRideModal({ ...editRideModal, totalSeats: Number(e.target.value) })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Available Seats</label>
                <input
                  type="number"
                  min={0}
                  max={editRideModal.totalSeats}
                  value={editRideModal.availableSeats}
                  onChange={(e) => setEditRideModal({ ...editRideModal, availableSeats: Number(e.target.value) })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Distance (km)</label>
                <input
                  type="number"
                  min={0}
                  value={editRideModal.distanceKm}
                  onChange={(e) => setEditRideModal({ ...editRideModal, distanceKm: Number(e.target.value) })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Commission Rule</label>
                <select
                  value={editRideModal.commissionOverrideType}
                  onChange={(e) => setEditRideModal({ ...editRideModal, commissionOverrideType: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                >
                  <option value="none">Global Default (10%)</option>
                  <option value="percentage">Custom Percentage (%)</option>
                  <option value="fixed">Custom Fixed Fee (₹)</option>
                </select>
              </div>
              {editRideModal.commissionOverrideType === 'percentage' && (
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Custom Rate (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={editRideModal.commissionOverridePct}
                    onChange={(e) => setEditRideModal({ ...editRideModal, commissionOverridePct: Number(e.target.value) })}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-xs"
                  />
                </div>
              )}
              {editRideModal.commissionOverrideType === 'fixed' && (
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Fixed Commission (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editRideModal.commissionOverrideFixedInr}
                    onChange={(e) => setEditRideModal({ ...editRideModal, commissionOverrideFixedInr: Number(e.target.value) })}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-xs"
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Luggage Allowance</label>
                <input
                  type="text"
                  value={editRideModal.luggageAllowance}
                  onChange={(e) => setEditRideModal({ ...editRideModal, luggageAllowance: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-semibold text-[#14213D]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={editRideModal.instantBook} onChange={(e) => setEditRideModal({ ...editRideModal, instantBook: e.target.checked })} className="accent-[#20A66A] w-4 h-4" />
                Instant Book
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={editRideModal.womenOnly} onChange={(e) => setEditRideModal({ ...editRideModal, womenOnly: e.target.checked })} className="accent-[#20A66A] w-4 h-4" />
                Women Only
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={editRideModal.smokingAllowed} onChange={(e) => setEditRideModal({ ...editRideModal, smokingAllowed: e.target.checked })} className="accent-[#20A66A] w-4 h-4" />
                Smoking Allowed
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={editRideModal.petsAllowed} onChange={(e) => setEditRideModal({ ...editRideModal, petsAllowed: e.target.checked })} className="accent-[#20A66A] w-4 h-4" />
                Pets Allowed
              </label>
            </div>

            <div className="text-xs">
              <label className="block font-semibold text-slate-600 mb-1">Driver / Admin Instructions</label>
              <textarea
                rows={2}
                value={editRideModal.instructions}
                onChange={(e) => setEditRideModal({ ...editRideModal, instructions: e.target.value })}
                className="w-full p-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditRideModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingRide} className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer">
                {savingRide ? 'Saving...' : 'Save Trip Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* VIEW BOOKING MODAL */}
      {viewBookingDetail && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg p-6 space-y-4 my-8 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#14213D]">
                  Booking: {viewBookingDetail.originCity} → {viewBookingDetail.destinationCity}
                </h3>
                <p className="text-slate-500">
                  Passenger: {viewBookingDetail.passengerName} ({viewBookingDetail.passengerPhone || viewBookingDetail.passengerEmail})
                </p>
              </div>
              <button type="button" onClick={() => setViewBookingDetail(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Total Fare</div>
                <div className="font-mono font-bold text-sm text-[#14213D]">{formatINR(viewBookingDetail.totalPayablePaise)}</div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">10% Fee</div>
                <div className="font-mono font-bold text-sm text-[#20A66A]">{formatINR(viewBookingDetail.adminCommissionPaise)}</div>
              </div>
              <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                <div className="text-slate-500">Driver Net</div>
                <div className="font-mono font-bold text-sm text-[#14213D]">{formatINR(viewBookingDetail.driverNetPaise)}</div>
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 space-y-1">
              <div><strong>Driver:</strong> {viewBookingDetail.driverName} ({viewBookingDetail.driverPhone || '—'})</div>
              <div><strong>Pickup / Drop:</strong> {viewBookingDetail.pickupStop} → {viewBookingDetail.dropoffStop}</div>
              <div><strong>Seats Booked:</strong> {viewBookingDetail.seatsBooked} · <strong>Method:</strong> {viewBookingDetail.paymentMethod.toUpperCase()}</div>
              <div><strong>Status:</strong> <span className="capitalize">{viewBookingDetail.bookingStatus}</span> · <strong>Payment:</strong> {(viewBookingDetail.paymentStatus || '').replace('_', ' ')}</div>
              {viewBookingDetail.cancellationReason && <div><strong>Reason:</strong> {viewBookingDetail.cancellationReason}</div>}
            </div>
            {viewBookingDetail.coPassengers?.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-1">
                <div className="font-bold text-[#14213D]">Passengers ({viewBookingDetail.coPassengers.length})</div>
                {viewBookingDetail.coPassengers.map((cp: any) => (
                  <div key={cp.id} className="text-slate-600">
                    Seat {cp.seatNumber}: {cp.fullName} ({cp.age} yrs, {cp.gender})
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* EDIT BOOKING MODAL */}
      {editBookingModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveBookingEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-[#14213D]">
              Edit Booking ({editBookingModal.passengerName})
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Pickup Stop</label>
                <input
                  type="text"
                  value={editBookingModal.pickupStop}
                  onChange={(e) => setEditBookingModal({ ...editBookingModal, pickupStop: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Drop-off Stop</label>
                <input
                  type="text"
                  value={editBookingModal.dropoffStop}
                  onChange={(e) => setEditBookingModal({ ...editBookingModal, dropoffStop: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Seats Booked</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={editBookingModal.seatsBooked}
                  onChange={(e) => setEditBookingModal({ ...editBookingModal, seatsBooked: Number(e.target.value) })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Payment Method</label>
                <select
                  value={editBookingModal.paymentMethod}
                  onChange={(e) => setEditBookingModal({ ...editBookingModal, paymentMethod: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="cashfree">{gwName}</option>
                  <option value="cash">Cash</option>
                  <option value="upi">Direct UPI</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Booking Status</label>
                <select
                  value={editBookingModal.bookingStatus}
                  onChange={(e) => setEditBookingModal({ ...editBookingModal, bookingStatus: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="requested">Requested</option>
                  <option value="accepted">Accepted</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="completed">Completed</option>
                  <option value="rejected">Rejected</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Payment Status</label>
                <select
                  value={editBookingModal.paymentStatus}
                  onChange={(e) => setEditBookingModal({ ...editBookingModal, paymentStatus: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="pending_trip_start">Pay After Trip Completion</option>
                  <option value="cashfree_pending">{gwName} Pending</option>
                  <option value="cashfree_paid">{gwName} Paid</option>
                  <option value="cash_pending">Cash Pending</option>
                  <option value="cash_collected">Cash Collected</option>
                  <option value="upi_pending">UPI Pending</option>
                  <option value="upi_paid">UPI Paid</option>
                  <option value="refunded">Refunded</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Cancellation / Admin Note</label>
              <input
                type="text"
                value={editBookingModal.cancellationReason}
                onChange={(e) => setEditBookingModal({ ...editBookingModal, cancellationReason: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditBookingModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingBooking} className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer">
                {savingBooking ? 'Saving...' : 'Save Booking'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT COMMISSION RULE MODAL */}
      {editRuleModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveRuleEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-[#14213D]">Edit Commission Plan</h3>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Plan Name *</label>
              <input
                type="text"
                required
                value={editRuleModal.name}
                onChange={(e) => setEditRuleModal({ ...editRuleModal, name: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Type</label>
                <select
                  value={editRuleModal.commissionType}
                  onChange={(e) => setEditRuleModal({ ...editRuleModal, commissionType: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Fee (₹)</option>
                </select>
              </div>
              {editRuleModal.commissionType === 'fixed' ? (
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Fixed (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={editRuleModal.fixedInr}
                    onChange={(e) => setEditRuleModal({ ...editRuleModal, fixedInr: Number(e.target.value) })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                  />
                </div>
              ) : (
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Percentage (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={editRuleModal.percentage}
                    onChange={(e) => setEditRuleModal({ ...editRuleModal, percentage: Number(e.target.value) })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
                  />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditRuleModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer">
                Save Rule
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT REVIEW MODAL */}
      {editReviewModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveReviewEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-[#14213D]">Edit Review</h3>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Rating (1–5)</label>
              <input
                type="number"
                min={1}
                max={5}
                value={editReviewModal.rating}
                onChange={(e) => setEditReviewModal({ ...editReviewModal, rating: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Review Comment</label>
              <textarea
                rows={3}
                value={editReviewModal.comment}
                onChange={(e) => setEditReviewModal({ ...editReviewModal, comment: e.target.value })}
                className="w-full p-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditReviewModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer">
                Update Review
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT SUPPORT TICKET MODAL */}
      {editTicketModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveTicketEdit} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4 text-xs">
            <div>
              <h3 className="text-base font-bold text-[#14213D]">Resolve / Update Support Ticket</h3>
              <p className="text-xs text-slate-500 mt-0.5">{editTicketModal.subject}</p>
              {editTicketModal.userEmail && (
                <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                  User: {editTicketModal.userName || 'Member'} ({editTicketModal.userEmail})
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Status</label>
                <select
                  value={editTicketModal.status}
                  onChange={(e) => setEditTicketModal({ ...editTicketModal, status: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="open">Open</option>
                  <option value="in_review">In Review</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Priority</label>
                <select
                  value={editTicketModal.priority}
                  onChange={(e) => setEditTicketModal({ ...editTicketModal, priority: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Admin Resolution Notes</label>
              <textarea
                rows={3}
                value={editTicketModal.adminNotes}
                onChange={(e) => setEditTicketModal({ ...editTicketModal, adminNotes: e.target.value })}
                placeholder="Write the solution or steps taken to resolve this issue..."
                className="w-full p-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-[#14213D] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={editTicketModal.sendEmail !== false}
                onChange={(e) => setEditTicketModal({ ...editTicketModal, sendEmail: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-[#20A66A]"
              />
              <span>
                Send resolution email to user from <strong className="font-mono">info@ridemitra.live</strong>
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditTicketModal(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#20A66A] text-white text-xs font-semibold cursor-pointer">
                Save &amp; Notify User
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#14213D]">{confirmDelete.title}</h3>
                <p className="text-xs text-slate-600 mt-1">{confirmDelete.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
