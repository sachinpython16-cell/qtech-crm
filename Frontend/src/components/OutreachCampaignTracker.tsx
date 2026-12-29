import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Activity,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
  RotateCcw,
  Search,
  ChevronDown,
  ChevronUp,
  Mail,
  SkipForward,
  Loader2,
  Eye,
  GitBranch,
  Send,
  X,
} from 'lucide-react';
import {
  outreachApi,
  BackendOutreachCampaign,
  BackendOutreachCampaignSummary,
  BackendOutreachRecipientLog,
} from '../services/outreachApi';
import { emailTemplatesApi } from '../services/mailSettingsApi';
import { EmailTemplate, emailTemplatesStorage } from '../types/outreach';
import { RichEmailEditor } from './RichEmailEditor';

interface OutreachCampaignTrackerProps {
  focusedCampaignId?: number | null;
  refreshSignal?: number;
  onActiveCountChange?: (activeCount: number) => void;
  onCampaignCompleted?: () => void;
}

type LogStatusFilter =
  | 'all'
  | 'opened'
  | 'unopened'
  | 'b_sent'
  | 'sent'
  | 'failed'
  | 'skipped_no_email';

export const OutreachCampaignTracker: React.FC<OutreachCampaignTrackerProps> = ({
  focusedCampaignId,
  refreshSignal = 0,
  onActiveCountChange,
  onCampaignCompleted,
}) => {
  const [campaigns, setCampaigns] = useState<BackendOutreachCampaignSummary[]>([]);
  const [totalCampaigns, setTotalCampaigns] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [expandedCampaignId, setExpandedCampaignId] = useState<number | null>(
    focusedCampaignId ?? null
  );
  const [selectedDetail, setSelectedDetail] = useState<BackendOutreachCampaign | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [retryingCampaignId, setRetryingCampaignId] = useState<number | null>(null);

  // Filters inside expanded recipient table
  const [logSearch, setLogSearch] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState<LogStatusFilter>('all');

  // Manual Template B Follow-up Modal State
  const [followupModalCampaign, setFollowupModalCampaign] =
    useState<BackendOutreachCampaign | null>(null);
  const [templates, setTemplates] = useState<EmailTemplate[]>(() => emailTemplatesStorage.get());
  const [followupTemplateId, setFollowupTemplateId] = useState<string>('custom');
  const [followupSubject, setFollowupSubject] = useState('');
  const [followupBody, setFollowupBody] = useState('');
  const [isSendingFollowup, setIsSendingFollowup] = useState(false);
  const [trackingStatus, setTrackingStatus] = useState<{
    tracking_enabled: boolean;
    public_base_url: string;
  } | null>(null);

  const fetchCampaignList = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    try {
      const [res, trackRes] = await Promise.allSettled([
        outreachApi.listCampaigns(0, 50),
        outreachApi.getTrackingStatus(),
      ]);
      if (trackRes.status === 'fulfilled') {
        setTrackingStatus(trackRes.value);
      }
      if (res.status !== 'fulfilled') {
        throw res.reason;
      }
      const listData = res.value;
      setCampaigns(listData.items);
      setTotalCampaigns(listData.total);
      setError(null);

      const active = listData.items.filter(
        (c) => c.status === 'queued' || c.status === 'processing'
      ).length;
      onActiveCountChange?.(active);

      setExpandedCampaignId((prev) => {
        if (prev !== null) return prev;
        if (focusedCampaignId) return focusedCampaignId;
        return listData.items.length > 0 ? listData.items[0].id : null;
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to load outreach campaign history.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [focusedCampaignId, onActiveCountChange]);

  const fetchCampaignDetail = useCallback(async (campaignId: number, silent = false) => {
    if (!silent) setIsLoadingDetail(true);
    try {
      const detail = await outreachApi.getCampaignStatus(campaignId);
      setSelectedDetail(detail);
      return detail;
    } catch (err: any) {
      if (!silent) {
        setError(err?.message || 'Failed to load campaign recipient logs.');
      }
      return null;
    } finally {
      if (!silent) setIsLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    fetchCampaignList(campaigns.length > 0);
  }, [refreshSignal, fetchCampaignList]);

  useEffect(() => {
    if (focusedCampaignId) {
      setExpandedCampaignId(focusedCampaignId);
    }
  }, [focusedCampaignId]);

  useEffect(() => {
    if (expandedCampaignId) {
      setLogSearch('');
      setLogStatusFilter('all');
      fetchCampaignDetail(expandedCampaignId);
    } else {
      setSelectedDetail(null);
    }
  }, [expandedCampaignId, fetchCampaignDetail]);

  const hasActiveCampaigns = useMemo(
    () =>
      campaigns.some((c) => c.status === 'queued' || c.status === 'processing') ||
      Boolean(
        selectedDetail?.logs.some(
          (l) =>
            (l.step_number === 2 && l.status === 'pending') ||
            l.followup_status === 'queued' ||
            l.followup_status === 'scheduled'
        )
      ),
    [campaigns, selectedDetail]
  );

  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const [simulatingLogId, setSimulatingLogId] = useState<number | null>(null);

  const handleSimulateLocalOpen = async (log: BackendOutreachRecipientLog) => {
    if (!log.tracking_token) return;
    setSimulatingLogId(log.id);
    setError(null);
    try {
      await fetch(`/api/v1/outreach/track/open/${log.tracking_token}.png`, {
        cache: 'no-store',
      });
      await fetchCampaignDetail(log.campaign_id, true);
      await fetchCampaignList(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to trigger open tracking endpoint.');
    } finally {
      setSimulatingLogId(null);
    }
  };

  useEffect(() => {
    if (!hasActiveCampaigns) return;

    const timer = setInterval(async () => {
      const prevActive = campaigns.filter(
        (c) => c.status === 'queued' || c.status === 'processing'
      ).length;

      try {
        const listRes = await outreachApi.listCampaigns(0, 50);
        setCampaigns(listRes.items);
        setTotalCampaigns(listRes.total);
        const nowActive = listRes.items.filter(
          (c) => c.status === 'queued' || c.status === 'processing'
        ).length;
        onActiveCountChange?.(nowActive);

        if (expandedCampaignId) {
          await fetchCampaignDetail(expandedCampaignId, true);
        }

        if (prevActive > 0 && nowActive === 0) {
          onCampaignCompleted?.();
        }
      } catch {
        // Silent retry on transient polling failure
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [hasActiveCampaigns, campaigns, expandedCampaignId, fetchCampaignDetail, onActiveCountChange, onCampaignCompleted]);

  const handleRetryFailed = async (campaignId: number) => {
    setRetryingCampaignId(campaignId);
    setError(null);
    try {
      const updated = await outreachApi.retryFailedCampaign(campaignId);
      setExpandedCampaignId(campaignId);
      setSelectedDetail(updated);
      await fetchCampaignList(true);
    } catch (err: any) {
      setError(err?.message || 'Could not re-queue failed recipients.');
    } finally {
      setRetryingCampaignId(null);
    }
  };

  const openManualFollowupModal = async (campaignId: number) => {
    setError(null);
    try {
      const [detailRes, tmplsRes] = await Promise.allSettled([
        outreachApi.getCampaignStatus(campaignId),
        emailTemplatesApi.listTemplates(),
      ]);
      const detail =
        detailRes.status === 'fulfilled'
          ? detailRes.value
          : selectedDetail?.id === campaignId
          ? selectedDetail
          : null;
      if (!detail) {
        setError('Could not load campaign details for follow-up.');
        return;
      }

      let availableTemplates = templates;
      if (tmplsRes.status === 'fulfilled') {
        availableTemplates = tmplsRes.value;
        setTemplates(availableTemplates);
        emailTemplatesStorage.save(availableTemplates);
      }

      if (detail.followup_subject && detail.followup_body_html) {
        setFollowupTemplateId(
          detail.followup_template_id ? String(detail.followup_template_id) : 'custom'
        );
        setFollowupSubject(detail.followup_subject);
        setFollowupBody(detail.followup_body_html);
      } else {
        const defB =
          availableTemplates.find((t) => t.templateRole === 'template_b') ||
          availableTemplates[0];
        if (defB) {
          setFollowupTemplateId(defB.id);
          setFollowupSubject(defB.subject);
          setFollowupBody(defB.body);
        } else {
          setFollowupTemplateId('custom');
          setFollowupSubject(`Following up on ${detail.subject || 'our earlier note'}`);
          setFollowupBody('');
        }
      }
      setFollowupModalCampaign(detail);
    } catch (err: any) {
      setError(err?.message || 'Unable to prepare Template B follow-up.');
    }
  };

  const handleDispatchManualFollowup = async () => {
    if (!followupModalCampaign) return;
    const plain = followupBody.replace(/<[^>]*>/g, '').trim();
    if (!followupSubject.trim() || !plain) {
      alert('Please enter both Template B subject and body content.');
      return;
    }

    setIsSendingFollowup(true);
    setError(null);
    try {
      const numericTmplId =
        followupTemplateId !== 'custom' && Number.isFinite(Number(followupTemplateId))
          ? Number(followupTemplateId)
          : undefined;
      const updated = await outreachApi.sendManualFollowUp(followupModalCampaign.id, {
        followupTemplateId: numericTmplId,
        followupSubject: followupSubject.trim(),
        followupBodyHtml: followupBody,
        logInteractions: true,
      });
      setSelectedDetail(updated);
      setExpandedCampaignId(updated.id);
      setFollowupModalCampaign(null);
      await fetchCampaignList(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to send Template B to readers.');
    } finally {
      setIsSendingFollowup(false);
    }
  };

  // Pair Step 1 rows with their Step 2 follow-up outcome (if any)
  const { step1Logs, step2ByParentId, unfollowedReadersCount } = useMemo(() => {
    if (!selectedDetail) {
      return {
        step1Logs: [] as BackendOutreachRecipientLog[],
        step2ByParentId: new Map<number, BackendOutreachRecipientLog>(),
        unfollowedReadersCount: 0,
      };
    }
    const s1 = selectedDetail.logs.filter((l) => l.step_number !== 2);
    const s2Map = new Map<number, BackendOutreachRecipientLog>();
    selectedDetail.logs
      .filter((l) => l.step_number === 2 && l.parent_log_id)
      .forEach((l) => {
        s2Map.set(l.parent_log_id as number, l);
      });

    const eligibleReaders = s1.filter(
      (l) =>
        l.status === 'sent' &&
        Boolean(l.opened_at) &&
        Boolean(l.recipient_email) &&
        l.followup_status !== 'queued' &&
        l.followup_status !== 'sent'
    ).length;

    return { step1Logs: s1, step2ByParentId: s2Map, unfollowedReadersCount: eligibleReaders };
  }, [selectedDetail]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return step1Logs.filter((log) => {
      if (logStatusFilter === 'opened' && !log.opened_at) return false;
      if (logStatusFilter === 'unopened' && (log.status !== 'sent' || Boolean(log.opened_at))) {
        return false;
      }
      if (logStatusFilter === 'b_sent' && log.followup_status !== 'sent') return false;
      if (
        (logStatusFilter === 'sent' ||
          logStatusFilter === 'failed' ||
          logStatusFilter === 'skipped_no_email') &&
        log.status !== logStatusFilter
      ) {
        return false;
      }

      if (q) {
        return (
          log.contact_name.toLowerCase().includes(q) ||
          log.company_name.toLowerCase().includes(q) ||
          (log.recipient_email || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [step1Logs, logSearch, logStatusFilter]);

  const renderStatusBadge = (camp: BackendOutreachCampaignSummary) => {
    if (camp.status === 'queued') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
          <Clock className="w-3 h-3" />
          Queued
        </span>
      );
    }
    if (camp.status === 'processing') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-[#EB673E] border border-orange-200">
          <Loader2 className="w-3 h-3 animate-spin" />
          Sending...
        </span>
      );
    }
    if (camp.status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
          <AlertCircle className="w-3 h-3" />
          Failed
        </span>
      );
    }
    if (camp.failed_count > 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          <AlertCircle className="w-3 h-3" />
          Completed with Errors
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3" />
        Completed
      </span>
    );
  };

  const renderLogStatusBadge = (status: string) => {
    if (status === 'sent') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          Sent
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
          <AlertCircle className="w-3 h-3" />
          Failed
        </span>
      );
    }
    if (status === 'skipped_no_email') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
          <SkipForward className="w-3 h-3" />
          Skipped
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
        <Clock className="w-3 h-3" />
        Pending
      </span>
    );
  };

  const renderFollowupCell = (log: BackendOutreachRecipientLog) => {
    const child = step2ByParentId.get(log.id);
    if (log.status !== 'sent') return <span className="text-slate-400">-</span>;

    if (log.followup_status === 'sent') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          B Sent {log.followup_sent_at ? `· ${new Date(log.followup_sent_at).toLocaleTimeString()}` : ''}
        </span>
      );
    }
    if (log.followup_status === 'scheduled') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
          <Clock className="w-3 h-3" />
          Due {log.followup_due_at ? new Date(log.followup_due_at).toLocaleTimeString() : 'Soon'}
        </span>
      );
    }
    if (log.followup_status === 'queued') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-50 text-[#EB673E] border border-orange-200">
          <Loader2 className="w-3 h-3 animate-spin" />
          Sending B...
        </span>
      );
    }
    if (log.followup_status === 'failed') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200"
          title={child?.error_message || 'Template B send failed'}
        >
          <AlertCircle className="w-3 h-3" />
          B Failed
        </span>
      );
    }
    if (log.opened_at) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-[#088395] border border-teal-200">
          <GitBranch className="w-3 h-3" />
          Ready for B
        </span>
      );
    }
    if (log.followup_status === 'waiting_read') {
      return <span className="text-[11px] text-slate-400">Waiting for Read</span>;
    }
    return <span className="text-slate-400">-</span>;
  };

  if (isLoading) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#088395] mb-2" />
        <p className="text-xs font-medium">Loading campaign delivery logs...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-teal-50 text-[#088395]">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              Background Dispatch, Read Tracking &amp; Template B Audit
              {hasActiveCampaigns && (
                <span className="text-[11px] font-semibold text-[#EB673E] bg-orange-50 px-2 py-0.5 rounded-full border border-orange-200 animate-pulse">
                  Live Polling
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500">
              Monitor who received and opened Template A, and follow up readers with Template B manually or automatically.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {trackingStatus && (
            <span
              title={
                trackingStatus.tracking_enabled
                  ? `Open tracking pixel active at ${trackingStatus.public_base_url}`
                  : 'Set PUBLIC_BASE_URL in Backend/.env (e.g. Cloudflare Tunnel, ngrok, or domain) so external Gmail opens update automatically'
              }
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border flex items-center gap-1.5 ${
                trackingStatus.tracking_enabled
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              {trackingStatus.tracking_enabled
                ? `Live Pixel: ${trackingStatus.public_base_url}`
                : 'Local Mode (PUBLIC_BASE_URL not set)'}
            </span>
          )}
          <span className="text-xs font-mono text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md">
            {totalCampaigns} Campaign{totalCampaigns === 1 ? '' : 's'}
          </span>
          <button
            onClick={() => {
              fetchCampaignList(false);
              if (expandedCampaignId) fetchCampaignDetail(expandedCampaignId);
            }}
            disabled={isRefreshing}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#088395]' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {campaigns.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
          <Mail className="w-10 h-10 mx-auto text-slate-300 mb-2" />
          <p className="text-sm font-semibold text-slate-600">No bulk email campaigns dispatched yet</p>
          <p className="text-xs text-slate-400 mt-1">
            Select contacts from the directory and send a bulk campaign to track delivery &amp; opens here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((camp) => {
            const isExpanded = expandedCampaignId === camp.id;
            const canRetry =
              camp.failed_count > 0 &&
              camp.status !== 'queued' &&
              camp.status !== 'processing';
            const openRate =
              camp.sent_count > 0 ? Math.round(((camp.opened_count || 0) / camp.sent_count) * 100) : 0;

            return (
              <div
                key={camp.id}
                className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden"
              >
                {/* Campaign Header Row */}
                <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono font-bold text-slate-400">
                        #{camp.id}
                      </span>
                      {renderStatusBadge(camp)}
                      {camp.followup_mode !== 'none' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-[#088395] border border-teal-200">
                          <GitBranch className="w-3 h-3" />
                          {camp.followup_mode === 'auto_on_read'
                            ? `Auto B (${camp.followup_delay_minutes}m delay)`
                            : 'Manual B'}
                        </span>
                      )}
                      <h3 className="text-sm font-bold text-slate-900 truncate">
                        {camp.subject}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span>
                        Started: <strong className="text-slate-700">{new Date(camp.created_at).toLocaleString()}</strong>
                      </span>
                      {camp.completed_at && (
                        <span>
                          Finished: <strong className="text-slate-700">{new Date(camp.completed_at).toLocaleString()}</strong>
                        </span>
                      )}
                      {camp.followup_subject && (
                        <span className="truncate max-w-xs" title={camp.followup_subject}>
                          Template B: <strong className="text-slate-700">{camp.followup_subject}</strong>
                        </span>
                      )}
                      {camp.error_message && (
                        <span className="text-red-600 font-medium truncate max-w-md" title={camp.error_message}>
                          Error: {camp.error_message}
                        </span>
                      )}
                    </div>

                    {/* Progress bar */}
                    <div className="flex items-center gap-3 pt-1 max-w-md">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                        <div
                          className={`h-full transition-all duration-300 ${
                            camp.status === 'failed'
                              ? 'bg-red-500'
                              : camp.failed_count > 0
                              ? 'bg-amber-500'
                              : 'bg-[#088395]'
                          }`}
                          style={{ width: `${camp.progress_percent}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono font-semibold text-slate-600 w-9 text-right">
                        {camp.progress_percent}%
                      </span>
                    </div>
                  </div>

                  {/* Counters & Controls */}
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-600" title="Total Recipients">
                        Total: <strong>{camp.total_recipients}</strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-emerald-700" title="Sent">
                        Sent: <strong>{camp.sent_count}</strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-[#088395]" title="Contacts Who Read Email A">
                        Read: <strong>{camp.opened_count || 0}</strong> ({openRate}%)
                      </span>
                      {(camp.followup_mode !== 'none' || (camp.followup_sent_count || 0) > 0) && (
                        <>
                          <span className="text-slate-300">|</span>
                          <span className="text-indigo-700" title="Template B Follow-ups Sent">
                            B Sent: <strong>{camp.followup_sent_count || 0}</strong>
                          </span>
                        </>
                      )}
                      {camp.failed_count > 0 && (
                        <>
                          <span className="text-slate-300">|</span>
                          <span className="text-red-600" title="Failed">
                            Failed: <strong>{camp.failed_count}</strong>
                          </span>
                        </>
                      )}
                    </div>

                    {(camp.opened_count || 0) > 0 && (
                      <button
                        onClick={() => openManualFollowupModal(camp.id)}
                        className="px-3 py-1.5 text-xs font-bold text-[#088395] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                        title="Send Template B to contacts who read Template A"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Send Template B to Readers
                      </button>
                    )}

                    {canRetry && (
                      <button
                        onClick={() => handleRetryFailed(camp.id)}
                        disabled={retryingCampaignId === camp.id}
                        className="px-3 py-1.5 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-2xs"
                      >
                        {retryingCampaignId === camp.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        Retry Failed ({camp.failed_count})
                      </button>
                    )}

                    <button
                      onClick={() =>
                        setExpandedCampaignId(isExpanded ? null : camp.id)
                      }
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors flex items-center gap-1.5 cursor-pointer ${
                        isExpanded
                          ? 'bg-[#088395] text-white border-[#088395]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span>{isExpanded ? 'Hide Logs' : 'Who Read & Logs'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Per-Recipient Delivery & Read Table */}
                {isExpanded && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                        <input
                          type="text"
                          value={logSearch}
                          onChange={(e) => setLogSearch(e.target.value)}
                          placeholder="Filter by contact, company, email..."
                          className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {unfollowedReadersCount > 0 && (
                          <button
                            onClick={() => openManualFollowupModal(camp.id)}
                            className="px-3 py-1.5 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Follow Up {unfollowedReadersCount} Reader{unfollowedReadersCount === 1 ? '' : 's'} with Template B
                          </button>
                        )}

                        <div className="flex flex-wrap items-center gap-1 bg-white border border-slate-200 p-1 rounded-lg text-[11px]">
                          {(
                            [
                              { id: 'all', label: 'All' },
                              { id: 'opened', label: 'Readers (Opened)' },
                              { id: 'unopened', label: 'Unopened' },
                              { id: 'b_sent', label: 'B Sent' },
                              { id: 'failed', label: 'Failed' },
                            ] as { id: LogStatusFilter; label: string }[]
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              onClick={() => setLogStatusFilter(tab.id)}
                              className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                                logStatusFilter === tab.id
                                  ? 'bg-[#088395] text-white'
                                  : 'text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {isLoadingDetail && (!selectedDetail || selectedDetail.id !== camp.id) ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin inline mr-1.5 text-[#088395]" />
                        Loading recipient delivery &amp; read logs...
                      </div>
                    ) : (
                      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                        <div className="overflow-x-auto max-h-80 overflow-y-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                              <tr>
                                <th className="py-2.5 px-3">Contact</th>
                                <th className="py-2.5 px-3">Company</th>
                                <th className="py-2.5 px-3">Email Address</th>
                                <th className="py-2.5 px-3">Template A</th>
                                <th className="py-2.5 px-3">Read Status</th>
                                <th className="py-2.5 px-3">Template B Follow-up</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {filteredLogs.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="py-6 text-center text-slate-400">
                                    No recipients match this filter.
                                  </td>
                                </tr>
                              ) : (
                                filteredLogs.map((log) => (
                                  <tr key={log.id} className="hover:bg-slate-50/70">
                                    <td className="py-2 px-3 font-semibold text-slate-900">
                                      {log.contact_name}
                                    </td>
                                    <td className="py-2 px-3 text-slate-600">
                                      {log.company_name}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-slate-700">
                                      {log.recipient_email || (
                                        <span className="text-slate-400 italic">No email</span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3">
                                      <div className="flex flex-col gap-0.5">
                                        {renderLogStatusBadge(log.status)}
                                        {log.sent_at && (
                                          <span className="text-[10px] font-mono text-slate-400">
                                            {new Date(log.sent_at).toLocaleTimeString()}
                                          </span>
                                        )}
                                        {log.error_message && (
                                          <span
                                            className="text-[10px] text-red-600 truncate max-w-[160px]"
                                            title={log.error_message}
                                          >
                                            {log.error_message}
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2 px-3">
                                      {log.status !== 'sent' ? (
                                        <span className="text-slate-400">-</span>
                                      ) : log.opened_at ? (
                                        <div className="flex flex-col gap-0.5">
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-[#088395] border border-teal-200 w-fit">
                                            <Eye className="w-3 h-3" />
                                            Read {log.open_count > 1 ? `(${log.open_count}x)` : ''}
                                          </span>
                                          <span className="text-[10px] font-mono text-slate-500">
                                            {new Date(log.opened_at).toLocaleTimeString()}
                                            {log.click_count > 0 ? ` · ${log.click_count} click` : ''}
                                          </span>
                                        </div>
                                      ) : (
                                        <div className="flex items-center gap-2">
                                          <span className="text-[11px] text-slate-400">Unopened</span>
                                          {isLocalhost && log.tracking_token && (
                                            <button
                                              type="button"
                                              onClick={() => handleSimulateLocalOpen(log)}
                                              disabled={simulatingLogId === log.id}
                                              title="Local PC Test: triggers real open-tracking endpoint on localhost without ngrok"
                                              className="px-2 py-0.5 text-[10px] font-semibold text-[#088395] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded cursor-pointer disabled:opacity-50"
                                            >
                                              {simulatingLogId === log.id ? 'Testing...' : 'Test Open'}
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2 px-3">{renderFollowupCell(log)}</td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MANUAL TEMPLATE B FOLLOW-UP MODAL */}
      {followupModalCampaign && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-2xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-[#088395]" />
                  Send Template B to Readers (Campaign #{followupModalCampaign.id})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Targets only contacts who read Template A and have not yet received Template B.
                </p>
              </div>
              <button
                onClick={() => setFollowupModalCampaign(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Template B
                </label>
                <select
                  value={followupTemplateId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setFollowupTemplateId(id);
                    if (id !== 'custom') {
                      const found = templates.find((t) => t.id === id);
                      if (found) {
                        setFollowupSubject(found.subject);
                        setFollowupBody(found.body);
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#088395]"
                >
                  <option value="custom">✏️ Custom Follow-up Draft</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.templateRole === 'template_b'
                        ? `[Template B] ${t.name}`
                        : t.templateRole === 'template_a'
                        ? `[Template A] ${t.name}`
                        : t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Template B Subject Line *
                </label>
                <input
                  type="text"
                  value={followupSubject}
                  onChange={(e) => setFollowupSubject(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Template B Content *
                </label>
                <RichEmailEditor
                  value={followupBody}
                  onChange={(html) => setFollowupBody(html)}
                  placeholder="Hi {{name}}, noticed you had a chance to review our previous email..."
                  minHeight="180px"
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                onClick={() => setFollowupModalCampaign(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleDispatchManualFollowup}
                disabled={isSendingFollowup}
                className="px-4 py-2 text-xs font-bold text-white bg-[#EB673E] hover:bg-[#D5562E] rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {isSendingFollowup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Send Template B Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
