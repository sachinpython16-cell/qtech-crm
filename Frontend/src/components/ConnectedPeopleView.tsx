import React, { useState, useMemo, useEffect } from 'react';
import { 
  Users, 
  Mail, 
  Building2, 
  Search, 
  Filter, 
  CheckSquare, 
  Square, 
  Send, 
  AlertCircle, 
  CheckCircle2, 
  FileSpreadsheet, 
  Sparkles,
  Phone,
  Briefcase,
  ChevronRight,
  ExternalLink,
  Plus,
  Download,
  Activity
} from 'lucide-react';
import { Company, ContactPerson } from '../types/crm';
import { contactApi } from '../services/contactApi';
import { outreachApi } from '../services/outreachApi';
import { OutreachCampaignTracker } from './OutreachCampaignTracker';

export type OutreachSubTab = 'directory' | 'tracker';

interface ConnectedPeopleViewProps {
  companies: Company[];
  contacts: ContactPerson[];
  onSelectCompany: (companyId: string) => void;
  onSelectContact?: (contactId: string) => void;
  onOpenBulkEmailModal: (selectedContacts: ContactPerson[]) => void;
  onOpenAddContact?: () => void;
  onOpenBulkImportModal?: () => void;
  activeSubTab?: OutreachSubTab;
  onSubTabChange?: (tab: OutreachSubTab) => void;
  focusedCampaignId?: number | null;
  campaignRefreshSignal?: number;
  onCampaignCompleted?: () => void;
}

export const ConnectedPeopleView: React.FC<ConnectedPeopleViewProps> = ({
  companies,
  contacts,
  onSelectCompany,
  onSelectContact,
  onOpenBulkEmailModal,
  onOpenAddContact,
  onOpenBulkImportModal,
  activeSubTab,
  onSubTabChange,
  focusedCampaignId,
  campaignRefreshSignal = 0,
  onCampaignCompleted,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<OutreachSubTab>('directory');
  const currentSubTab = activeSubTab ?? internalSubTab;
  const setSubTab = (tab: OutreachSubTab) => {
    if (onSubTabChange) onSubTabChange(tab);
    else setInternalSubTab(tab);
  };
  const [activeCampaignCount, setActiveCampaignCount] = useState(0);

  // Check active background campaigns on mount / refresh signal so badge stays accurate
  useEffect(() => {
    let active = true;
    outreachApi.listCampaigns(0, 20)
      .then((res) => {
        if (!active) return;
        const count = res.items.filter(
          (c) => c.status === 'queued' || c.status === 'processing'
        ).length;
        setActiveCampaignCount(count);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [campaignRefreshSignal]);
  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string>('all');
  const [emailStatusFilter, setEmailStatusFilter] = useState<'all' | 'has_email' | 'missing_email'>('all');

  // Selection State for Bulk Mail
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());

  // Company Lookup map
  const companyMap = useMemo(() => {
    const map = new Map<string, Company>();
    companies.forEach(c => map.set(String(c.id), c));
    return map;
  }, [companies]);

  // Filtered Contacts List
  const filteredContacts = useMemo(() => {
    return contacts.filter(contact => {
      // Company Filter
      if (selectedCompanyFilter !== 'all' && String(contact.companyId) !== selectedCompanyFilter) {
        return false;
      }

      // Email Status Filter
      const hasEmail = Boolean(contact.email && contact.email.trim().length > 0);
      if (emailStatusFilter === 'has_email' && !hasEmail) return false;
      if (emailStatusFilter === 'missing_email' && hasEmail) return false;

      // Search Query Filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const comp = companyMap.get(String(contact.companyId));
        const compName = comp?.name.toLowerCase() || '';
        const name = (contact.name || '').toLowerCase();
        const designation = (contact.designation || '').toLowerCase();
        const email = (contact.email || '').toLowerCase();

        return (
          name.includes(query) ||
          compName.includes(query) ||
          designation.includes(query) ||
          email.includes(query)
        );
      }

      return true;
    });
  }, [contacts, selectedCompanyFilter, emailStatusFilter, searchQuery, companyMap]);

  // Eligible contacts with valid email addresses among filtered
  const filteredWithEmail = useMemo(() => {
    return filteredContacts.filter(c => Boolean(c.email && c.email.trim().length > 0));
  }, [filteredContacts]);

  // Overall statistics
  const stats = useMemo(() => {
    const total = contacts.length;
    const withEmail = contacts.filter(c => Boolean(c.email && c.email.trim())).length;
    const missingEmail = total - withEmail;
    return { total, withEmail, missingEmail };
  }, [contacts]);

  // Toggle Single Contact Selection
  const handleToggleSelect = (contactId: string) => {
    setSelectedContactIds(prev => {
      const next = new Set(prev);
      if (next.has(contactId)) {
        next.delete(contactId);
      } else {
        next.add(contactId);
      }
      return next;
    });
  };

  // Select All Filtered
  const handleSelectAllFiltered = () => {
    if (selectedContactIds.size === filteredContacts.length && filteredContacts.length > 0) {
      setSelectedContactIds(new Set());
    } else {
      setSelectedContactIds(new Set(filteredContacts.map(c => String(c.id))));
    }
  };

  // Select Only Valid Email Recipients
  const handleSelectOnlyWithEmail = () => {
    setSelectedContactIds(new Set(filteredWithEmail.map(c => String(c.id))));
  };

  // Launch Bulk Email Composer
  const handleTriggerBulkEmail = () => {
    const selectedList = contacts.filter(c => selectedContactIds.has(String(c.id)));
    if (selectedList.length === 0) return;
    onOpenBulkEmailModal(selectedList);
  };

  // Quick single email trigger
  const handleTriggerSingleEmail = (contact: ContactPerson) => {
    onOpenBulkEmailModal([contact]);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Metrics */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 tracking-tight flex items-center gap-2.5">
            <Users className="w-6 h-6 text-[#088395]" />
            Company Connected People &amp; Outreach
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Directory of builders, decision-makers, and key client contacts for targeted personalized bulk campaigns.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={async () => {
              try {
                const blob = await contactApi.exportContactsToExcel({
                  company_id: selectedCompanyFilter,
                  search: searchQuery || undefined,
                  has_email: emailStatusFilter,
                });
                const stamp = new Date().toISOString().slice(0, 10);
                contactApi.downloadBlob(blob, `contacts_export_${stamp}.xlsx`);
              } catch (err: any) {
                alert(err?.message || 'Failed to export contacts.');
              }
            }}
            title="Export filtered contacts to Excel (.xlsx)"
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <Download className="w-4 h-4 text-[#088395]" />
            Export Excel
          </button>

          <button
            onClick={() => onOpenBulkImportModal && onOpenBulkImportModal()}
            title="Download template format or upload filled Excel builder/client sheet"
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            Upload Builder Excel
          </button>

          {onOpenAddContact && (
            <button
              onClick={onOpenAddContact}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-[#088395] hover:bg-[#066B7A] rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Add Contact
            </button>
          )}
        </div>
      </div>

      {/* Sub-Navigation Tabs: Contact Directory vs Campaign Delivery Tracker */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-0">
        <button
          onClick={() => setSubTab('directory')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
            currentSubTab === 'directory'
              ? 'border-[#088395] text-[#088395]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Users className="w-4 h-4" />
          Contact Directory &amp; Compose
        </button>

        <button
          onClick={() => setSubTab('tracker')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
            currentSubTab === 'tracker'
              ? 'border-[#088395] text-[#088395]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Activity className="w-4 h-4" />
          Campaigns &amp; Delivery Tracker
          {activeCampaignCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#EB673E] text-white rounded-full animate-pulse">
              {activeCampaignCount} Running
            </span>
          )}
        </button>
      </div>

      {currentSubTab === 'tracker' ? (
        <OutreachCampaignTracker
          focusedCampaignId={focusedCampaignId}
          refreshSignal={campaignRefreshSignal}
          onActiveCountChange={setActiveCampaignCount}
          onCampaignCompleted={onCampaignCompleted}
        />
      ) : (
        <>
          {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-slate-500 uppercase tracking-wider block">
              Total Contacts
            </span>
            <span className="text-2xl font-bold font-mono text-slate-900 mt-1 block">
              {stats.total}
            </span>
          </div>
          <div className="p-3 bg-slate-100 text-slate-600 rounded-lg">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-emerald-600 uppercase tracking-wider block">
              Reachable (Has Email)
            </span>
            <span className="text-2xl font-bold font-mono text-emerald-700 mt-1 block">
              {stats.withEmail}
            </span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-amber-600 uppercase tracking-wider block">
              Missing Email
            </span>
            <span className="text-2xl font-bold font-mono text-amber-700 mt-1 block">
              {stats.missingEmail}
            </span>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-lg">
            <AlertCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-[#EB673E] uppercase tracking-wider block">
              Selected in Batch
            </span>
            <span className="text-2xl font-bold font-mono text-[#EB673E] mt-1 block">
              {selectedContactIds.size}
            </span>
          </div>
          <div className="p-3 bg-orange-50 text-[#EB673E] rounded-lg">
            <Mail className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search contact, company, role, email..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395]"
            />
          </div>

          {/* Company Filter Dropdown */}
          <div>
            <select
              value={selectedCompanyFilter}
              onChange={(e) => setSelectedCompanyFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#088395] bg-white text-slate-700"
            >
              <option value="all">🏢 All Associated Companies ({companies.length})</option>
              {companies.map(comp => (
                <option key={comp.id} value={String(comp.id)}>
                  {comp.name} {comp.industry ? `(${comp.industry})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Email Status Filter */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            <button
              onClick={() => setEmailStatusFilter('all')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                emailStatusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({contacts.length})
            </button>
            <button
              onClick={() => setEmailStatusFilter('has_email')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                emailStatusFilter === 'has_email'
                  ? 'bg-emerald-600 text-white shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              With Email ({stats.withEmail})
            </button>
            <button
              onClick={() => setEmailStatusFilter('missing_email')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                emailStatusFilter === 'missing_email'
                  ? 'bg-amber-600 text-white shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Missing ({stats.missingEmail})
            </button>
          </div>
        </div>

        {/* Selection Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-2">
            <button
              onClick={handleSelectAllFiltered}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              {selectedContactIds.size === filteredContacts.length && filteredContacts.length > 0 ? (
                <CheckSquare className="w-3.5 h-3.5 text-[#088395]" />
              ) : (
                <Square className="w-3.5 h-3.5 text-slate-400" />
              )}
              {selectedContactIds.size === filteredContacts.length && filteredContacts.length > 0
                ? 'Deselect All'
                : `Select Filtered (${filteredContacts.length})`}
            </button>

            <button
              onClick={handleSelectOnlyWithEmail}
              className="px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Select Only Reachable ({filteredWithEmail.length})
            </button>

            {selectedContactIds.size > 0 && (
              <button
                onClick={() => setSelectedContactIds(new Set())}
                className="text-xs text-slate-500 hover:text-slate-700 px-2 py-1 underline cursor-pointer"
              >
                Clear selection
              </button>
            )}
          </div>

          {/* Main Bulk Dispatch Button */}
          <button
            onClick={handleTriggerBulkEmail}
            disabled={selectedContactIds.size === 0}
            className={`px-4 py-2 text-xs font-bold rounded-lg transition-all flex items-center gap-2 shadow-xs cursor-pointer ${
              selectedContactIds.size > 0
                ? 'bg-[#EB673E] hover:bg-[#D5562E] text-white scale-100 ring-2 ring-[#EB673E]/20'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Compose Bulk Email ({selectedContactIds.size})</span>
          </button>
        </div>
      </div>

      {/* Connected People Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4 w-10 text-center">
                  <span className="sr-only">Select</span>
                </th>
                <th className="py-3 px-4">Contact Person</th>
                <th className="py-3 px-4">Designation / Role</th>
                <th className="py-3 px-4">Associated Company</th>
                <th className="py-3 px-4">Email Address</th>
                <th className="py-3 px-4">Phone Number</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredContacts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Users className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                    <p className="font-medium text-slate-600">No connected contacts match the selected criteria.</p>
                    <p className="text-slate-400 text-[11px] mt-0.5">Try adjusting your search terms or company filter.</p>
                  </td>
                </tr>
              ) : (
                filteredContacts.map(contact => {
                  const isSelected = selectedContactIds.has(String(contact.id));
                  const company = companyMap.get(String(contact.companyId));
                  const hasEmail = Boolean(contact.email && contact.email.trim());

                  return (
                    <tr
                      key={contact.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isSelected ? 'bg-teal-50/30' : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleSelect(String(contact.id))}
                          className="text-slate-400 hover:text-[#088395] cursor-pointer inline-flex items-center justify-center"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#088395]" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300" />
                          )}
                        </button>
                      </td>

                      {/* Contact Info */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-[#088395]/10 text-[#088395] font-bold flex items-center justify-center text-xs shrink-0">
                            {contact.name.charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                              {contact.name}
                              {contact.isPrimary && (
                                <span className="px-1.5 py-0.2 text-[9px] font-bold bg-amber-100 text-amber-800 rounded">
                                  Primary
                                </span>
                              )}
                            </div>
                            {contact.notes && (
                              <p className="text-[11px] text-slate-400 line-clamp-1 max-w-xs">
                                {contact.notes}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Designation */}
                      <td className="py-3 px-4 text-slate-700">
                        {contact.designation || (
                          <span className="text-slate-400 italic">Not specified</span>
                        )}
                      </td>

                      {/* Associated Company */}
                      <td className="py-3 px-4">
                        {company ? (
                          <button
                            onClick={() => onSelectCompany(String(company.id))}
                            className="font-medium text-[#088395] hover:underline flex items-center gap-1 text-left cursor-pointer"
                          >
                            <Building2 className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[180px]">{company.name}</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">Unknown Company</span>
                        )}
                      </td>

                      {/* Email Address */}
                      <td className="py-3 px-4 font-mono">
                        {hasEmail ? (
                          <span className="text-slate-700 flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {contact.email}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            <AlertCircle className="w-3 h-3 text-amber-500" />
                            Missing Email
                          </span>
                        )}
                      </td>

                      {/* Phone */}
                      <td className="py-3 px-4 text-slate-600 font-mono">
                        {contact.phone ? (
                          <span className="flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            {contact.phone}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => handleTriggerSingleEmail(contact)}
                          disabled={!hasEmail}
                          title={hasEmail ? `Send email to ${contact.name}` : 'Cannot send email (missing address)'}
                          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                            hasEmail
                              ? 'text-[#088395] hover:bg-teal-50'
                              : 'text-slate-300 cursor-not-allowed'
                          }`}
                        >
                          <Send className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
    </div>
  );
};
