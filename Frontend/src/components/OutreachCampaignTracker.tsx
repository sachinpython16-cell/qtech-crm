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
} from 'lucide-react';
import {
  outreachApi,
  BackendOutreachCampaign,
  BackendOutreachCampaignSummary,
} from '../services/outreachApi';

interface OutreachCampaignTrackerProps {
  focusedCampaignId?: number | null;
  refreshSignal?: number;
  onActiveCountChange?: (activeCount: number) => void;
  onCampaignCompleted?: () => void;
}

type LogStatusFilter = 'all' | 'sent' | 'failed' | 'pending' | 'skipped_no_email';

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

  const fetchCampaignList = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    try {
      const res = await outreachApi.listCampaigns(0, 50);
      setCampaigns(res.items);
      setTotalCampaigns(res.total);
      setError(null);

      const active = res.items.filter(
        (c) => c.status === 'queued' || c.status === 'processing'
      ).length;
      onActiveCountChange?.(active);

      setExpandedCampaignId((prev) => {
        if (prev !== null) return prev;
        if (focusedCampaignId) return focusedCampaignId;
        return res.items.length > 0 ? res.items[0].id : null;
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

  // Load list initially & whenever refreshSignal updates
  useEffect(() => {
    fetchCampaignList(campaigns.length > 0);
  }, [refreshSignal, fetchCampaignList]);

  // Expand focused campaign if updated externally
  useEffect(() => {
    if (focusedCampaignId) {
      setExpandedCampaignId(focusedCampaignId);
    }
  }, [focusedCampaignId]);

  // Load details whenever expandedCampaignId changes
  useEffect(() => {
    if (expandedCampaignId) {
      setLogSearch('');
      setLogStatusFilter('all');
      fetchCampaignDetail(expandedCampaignId);
    } else {
      setSelectedDetail(null);
    }
  }, [expandedCampaignId, fetchCampaignDetail]);

  // Auto-poll whenever any campaign is still queued or processing
  const hasActiveCampaigns = useMemo(
    () => campaigns.some((c) => c.status === 'queued' || c.status === 'processing'),
    [campaigns]
  );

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

  const filteredLogs = useMemo(() => {
    if (!selectedDetail) return [];
    const q = logSearch.trim().toLowerCase();
    return selectedDetail.logs.filter((log) => {
      if (logStatusFilter !== 'all' && log.status !== logStatusFilter) return false;
      if (q) {
        return (
          log.contact_name.toLowerCase().includes(q) ||
          log.company_name.toLowerCase().includes(q) ||
          (log.recipient_email || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [selectedDetail, logSearch, logStatusFilter]);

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
              Background Dispatch &amp; Delivery Audit
              {hasActiveCampaigns && (
                <span className="text-[11px] font-semibold text-[#EB673E] bg-orange-50 px-2 py-0.5 rounded-full border border-orange-200 animate-pulse">
                  Live Polling
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500">
              Track every bulk campaign, verify which contacts received emails, and retry failed deliveries.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
            Select contacts from the directory and send a bulk campaign to track delivery logs here.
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
                    <div className="flex items-center gap-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                      <span className="text-slate-600" title="Total Recipients">
                        Total: <strong>{camp.total_recipients}</strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-emerald-700" title="Sent">
                        Sent: <strong>{camp.sent_count}</strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="text-red-600" title="Failed">
                        Failed: <strong>{camp.failed_count}</strong>
                      </span>
                      {camp.skipped_count > 0 && (
                        <>
                          <span className="text-slate-300">|</span>
                          <span className="text-amber-700" title="Skipped (No Email)">
                            Skipped: <strong>{camp.skipped_count}</strong>
                          </span>
                        </>
                      )}
                    </div>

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
                      <span>{isExpanded ? 'Hide Logs' : 'Who Received'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Per-Recipient Delivery Table */}
                {isExpanded && (
                  <div className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {/* Search recipients */}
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

                      {/* Status filter pills */}
                      <div className="flex flex-wrap items-center gap-1 bg-white border border-slate-200 p-1 rounded-lg text-[11px]">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'sent', label: 'Sent' },
                            { id: 'failed', label: 'Failed' },
                            { id: 'pending', label: 'Pending' },
                            { id: 'skipped_no_email', label: 'Skipped' },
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

                    {isLoadingDetail && (!selectedDetail || selectedDetail.id !== camp.id) ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        <Loader2 className="w-4 h-4 animate-spin inline mr-1.5 text-[#088395]" />
                        Loading recipient delivery logs...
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
                                <th className="py-2.5 px-3">Status</th>
                                <th className="py-2.5 px-3">Sent At</th>
                                <th className="py-2.5 px-3">Details / Error</th>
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
                                      {renderLogStatusBadge(log.status)}
                                    </td>
                                    <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                                      {log.sent_at
                                        ? new Date(log.sent_at).toLocaleTimeString()
                                        : '-'}
                                    </td>
                                    <td className="py-2 px-3 text-[11px] text-slate-500 max-w-xs truncate" title={log.error_message || ''}>
                                      {log.error_message ? (
                                        <span className="text-red-600">{log.error_message}</span>
                                      ) : log.status === 'sent' ? (
                                        <span className="text-emerald-700">Delivered</span>
                                      ) : (
                                        '-'
                                      )}
                                    </td>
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
    </div>
  );
};
