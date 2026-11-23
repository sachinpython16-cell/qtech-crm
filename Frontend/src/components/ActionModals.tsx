import React, { useState, useEffect } from 'react';
import { X, Building2, UserPlus, Briefcase, CalendarClock, MessageSquare, AlertCircle, Loader2, Edit, Plus, FileSpreadsheet, Download, Filter } from 'lucide-react';
import { Company, ContactPerson, InquiryDeal, FollowUpRecord, FollowUpSequence, FollowUpStatus, FollowUpUpdateInput, DealType, DealStatus, RelationshipStatus } from '../types/crm';
import { advanceSequence } from '../services/storage';
import { companyApi } from '../services/companyApi';
import { dealApi } from '../services/dealApi';
import { SuggestiveCombobox } from './common/SuggestiveCombobox';
import {
  COMMON_INDUSTRIES,
  COMMON_LOCATIONS,
  COMMON_DESIGNATIONS,
  COMMON_PROJECT_TITLES,
  COMMON_LOST_REASONS,
  COMMON_CHANNELS,
  COMMON_PERFORMED_BY,
  COMMON_FOLLOW_UP_OUTCOMES,
  COMMON_INTERACTION_TYPES,
} from '../data/suggestionPresets';

const getTodayStr = () => new Date().toISOString().slice(0, 10);
const getFutureDateStr = (days: number = 7) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

// ----------------------------------------------------
// 1. ADD COMPANY MODAL
// ----------------------------------------------------
interface AddCompanyModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingCompanies: Company[];
  onAddCompany: (company: Omit<Company, 'id' | 'firstEngagedDate' | 'lastInteractionDate'>) => Promise<boolean | void> | void;
}

export const AddCompanyModal: React.FC<AddCompanyModalProps> = ({
  isOpen,
  onClose,
  existingCompanies,
  onAddCompany,
}) => {
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [relationshipStatus, setRelationshipStatus] = useState<RelationshipStatus>('active');
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Company name is required.');
      return;
    }

    // Client-side quick duplicate check
    const isDuplicate = existingCompanies.some(
      c => c.name.toLowerCase().trim() === name.toLowerCase().trim()
    );
    if (isDuplicate) {
      setError('A company with this name already exists in the system to avoid duplicate records.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onAddCompany({
        name: name.trim(),
        industry: industry.trim() || 'General Enterprise',
        relationshipStatus,
        location: location.trim() || 'Global / Remote',
        website: website.trim().replace(/^https?:\/\//, ''),
        notes: notes.trim(),
      });

      setName('');
      setIndustry('');
      setLocation('');
      setWebsite('');
      setNotes('');
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create company. Please check your connection.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#EB673E]" />
            <h3 className="font-display font-bold text-base text-slate-900">Add New Company</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Company Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
              placeholder="e.g. Acme Industrial Dynamics"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <SuggestiveCombobox
              label="Industry"
              value={industry}
              onChange={setIndustry}
              suggestions={[
                ...COMMON_INDUSTRIES,
                ...existingCompanies.map(c => c.industry),
              ]}
              placeholder="Select or type e.g. Healthcare Logistics"
            />

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Relationship Status</label>
              <select
                value={relationshipStatus}
                onChange={(e) => setRelationshipStatus(e.target.value as RelationshipStatus)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="active">Currently Working With Us (Active)</option>
                <option value="previous">Previously Worked With (Past)</option>
                <option value="prospect">Prospect / New Inquiries</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <SuggestiveCombobox
              label="Location"
              value={location}
              onChange={setLocation}
              suggestions={[
                ...COMMON_LOCATIONS,
                ...existingCompanies.map(c => c.location),
              ]}
              placeholder="Select or type e.g. Chicago, IL"
            />

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Website</label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="e.g. acmeindustrial.com"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Relationship Context & Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Background on how we engaged, past agreements, key priorities..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#EB673E] hover:bg-[#d85830] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Saving...' : 'Save Company'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 1B. EDIT COMPANY MODAL
// ----------------------------------------------------
interface EditCompanyModalProps {
  isOpen: boolean;
  onClose: () => void;
  company: Company | null;
  companies?: Company[];
  onUpdateCompany: (companyId: string, data: Partial<Company>) => Promise<boolean | void> | void;
}

export const EditCompanyModal: React.FC<EditCompanyModalProps> = ({
  isOpen,
  onClose,
  company,
  companies = [],
  onUpdateCompany,
}) => {
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [relationshipStatus, setRelationshipStatus] = useState<RelationshipStatus>('active');
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [notes, setNotes] = useState('');
  const [firstEngagedDate, setFirstEngagedDate] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (company) {
      setName(company.name || '');
      setIndustry(company.industry || '');
      setRelationshipStatus(company.relationshipStatus || 'active');
      setLocation(company.location || '');
      setWebsite(company.website || '');
      setNotes(company.notes || '');
      setFirstEngagedDate(company.firstEngagedDate || '');
      setError('');
    }
  }, [company, isOpen]);

  if (!isOpen || !company) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Company name is required.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onUpdateCompany(company.id, {
        name: name.trim(),
        industry: industry.trim() || 'General Enterprise',
        relationshipStatus,
        location: location.trim() || 'Global / Remote',
        website: website.trim().replace(/^https?:\/\//, ''),
        notes: notes.trim(),
        firstEngagedDate: firstEngagedDate.trim() || company.firstEngagedDate,
      });
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to update company. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#088395]" />
            <h3 className="font-display font-bold text-base text-slate-900">Edit Company Details</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Company Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <SuggestiveCombobox
              label="Industry"
              value={industry}
              onChange={setIndustry}
              suggestions={[
                ...COMMON_INDUSTRIES,
                ...companies.map(c => c.industry),
              ]}
              placeholder="Select or type custom..."
            />

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Relationship Status</label>
              <select
                value={relationshipStatus}
                onChange={(e) => setRelationshipStatus(e.target.value as RelationshipStatus)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="active">Currently Working With Us (Active)</option>
                <option value="previous">Previously Worked With (Past)</option>
                <option value="prospect">Prospect / New Inquiries</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <SuggestiveCombobox
              label="Location"
              value={location}
              onChange={setLocation}
              suggestions={[
                ...COMMON_LOCATIONS,
                ...companies.map(c => c.location),
              ]}
              placeholder="Select or type custom..."
            />

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Website</label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">First Engaged Date</label>
            <input
              type="date"
              value={firstEngagedDate}
              onChange={(e) => setFirstEngagedDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Relationship Context & Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#088395] hover:bg-[#077080] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Updating...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 2. ADD CONTACT PERSON MODAL
// ----------------------------------------------------
interface AddContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  companies: Company[];
  existingContacts: ContactPerson[];
  initialCompanyId?: string;
  onAddContact: (contact: Omit<ContactPerson, 'id' | 'lastContactedDate'>) => Promise<boolean | void> | void;
}

export const AddContactModal: React.FC<AddContactModalProps> = ({
  isOpen,
  onClose,
  companies,
  existingContacts,
  initialCompanyId,
  onAddContact,
}) => {
  const [companyId, setCompanyId] = useState(initialCompanyId || '');
  const [name, setName] = useState('');
  const [designation, setDesignation] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Synchronize companyId when modal opens or companies list changes
  React.useEffect(() => {
    if (isOpen) {
      if (initialCompanyId && companies.some(c => String(c.id) === String(initialCompanyId))) {
        setCompanyId(String(initialCompanyId));
      } else if (companies.length > 0) {
        if (!companyId || !companies.some(c => String(c.id) === String(companyId))) {
          setCompanyId(String(companies[0].id));
        }
      } else {
        setCompanyId('');
      }
      setError('');
    }
  }, [isOpen, initialCompanyId, companies]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId || !companyId.trim() || Number(companyId) <= 0) {
      setError('Please select an associated company. Create a company first if none exist.');
      return;
    }
    if (!name.trim()) {
      setError('Contact name is required.');
      return;
    }

    // Check duplicate email (if email is provided)
    if (email.trim()) {
      const duplicate = existingContacts.find(
        c => c.email && c.email.toLowerCase().trim() === email.toLowerCase().trim()
      );
      if (duplicate) {
        setError(`A contact with email "${email}" already exists (${duplicate.name}). Avoiding duplicates as required.`);
        return;
      }
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onAddContact({
        companyId: String(companyId),
        name: name.trim(),
        designation: designation.trim() || 'Representative',
        email: email.trim(),
        phone: phone.trim(),
        isPrimary,
        notes: notes.trim(),
      });

      setName('');
      setDesignation('');
      setEmail('');
      setPhone('');
      setIsPrimary(false);
      setNotes('');
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create contact person.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[#088395]" />
            <h3 className="font-display font-bold text-base text-slate-900">Add Contact Person</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Associated Company *</label>
            <select
              required
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            >
              {companies.length === 0 ? (
                <option value="" disabled>No companies found - please create one first</option>
              ) : (
                companies.map((comp) => (
                  <option key={comp.id} value={comp.id}>
                    {comp.name} {comp.industry ? `(${comp.industry})` : ''}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sarah Jenkins"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>

            <SuggestiveCombobox
              label="Designation / Title"
              value={designation}
              onChange={setDesignation}
              suggestions={[
                ...COMMON_DESIGNATIONS,
                ...existingContacts.map(c => c.designation),
              ]}
              placeholder="Select or type e.g. VP of Operations"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. sjenkins@company.com"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Phone Number</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +1 (555) 019-2834"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="isPrimary"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="w-4 h-4 text-[#088395] rounded border-slate-300"
            />
            <label htmlFor="isPrimary" className="text-slate-700 font-medium cursor-pointer">
              Mark as Primary Contact for this company
            </label>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Notes / Relationship Context</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Communication preferences, background notes..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#088395] hover:bg-[#077080] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Saving...' : 'Save Contact'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 2B. EDIT CONTACT PERSON MODAL
// ----------------------------------------------------
interface EditContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  contact: ContactPerson | null;
  companies: Company[];
  onUpdateContact: (contactId: string, data: Partial<ContactPerson>) => Promise<boolean | void> | void;
}

export const EditContactModal: React.FC<EditContactModalProps> = ({
  isOpen,
  onClose,
  contact,
  companies,
  onUpdateContact,
}) => {
  const [companyId, setCompanyId] = useState('');
  const [name, setName] = useState('');
  const [designation, setDesignation] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (contact) {
      setCompanyId(contact.companyId || (companies[0]?.id || ''));
      setName(contact.name || '');
      setDesignation(contact.designation || '');
      setEmail(contact.email || '');
      setPhone(contact.phone || '');
      setIsPrimary(Boolean(contact.isPrimary));
      setNotes(contact.notes || '');
      setError('');
    }
  }, [contact, isOpen, companies]);

  if (!isOpen || !contact) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Contact name is required.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onUpdateContact(contact.id, {
        companyId,
        name: name.trim(),
        designation: designation.trim() || 'Representative',
        email: email.trim(),
        phone: phone.trim(),
        isPrimary,
        notes: notes.trim(),
      });
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to update contact.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[#088395]" />
            <h3 className="font-display font-bold text-base text-slate-900">Edit Contact Details</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Associated Company</label>
            <select
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            >
              {companies.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  {comp.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>

            <SuggestiveCombobox
              label="Designation / Title"
              value={designation}
              onChange={setDesignation}
              suggestions={COMMON_DESIGNATIONS}
              placeholder="Select or type custom..."
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="editIsPrimary"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="w-4 h-4 text-[#088395] rounded border-slate-300"
            />
            <label htmlFor="editIsPrimary" className="text-slate-700 font-medium cursor-pointer">
              Mark as Primary Contact for this company
            </label>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#088395] hover:bg-[#077080] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Updating...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 3. ADD DEAL / INQUIRY MODAL (NO FINANCIAL DATA!)
// ----------------------------------------------------
interface AddDealModalProps {
  isOpen: boolean;
  onClose: () => void;
  companies: Company[];
  contacts: ContactPerson[];
  initialCompanyId?: string;
  initialContactId?: string;
  onAddDeal: (deal: Omit<InquiryDeal, 'id' | 'currentFollowUpStage'>) => Promise<boolean | void> | void;
}

export const AddDealModal: React.FC<AddDealModalProps> = ({
  isOpen,
  onClose,
  companies,
  contacts,
  initialCompanyId,
  initialContactId,
  onAddDeal,
}) => {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DealType>('Inquiry');
  const [companyId, setCompanyId] = useState(initialCompanyId || '');
  const [contactPersonId, setContactPersonId] = useState(initialContactId || '');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [notes, setNotes] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState(() => getFutureDateStr(3));
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  React.useEffect(() => {
    if (isOpen) {
      if (initialCompanyId && companies.some(c => String(c.id) === String(initialCompanyId))) {
        setCompanyId(String(initialCompanyId));
      } else if (companies.length > 0) {
        if (!companyId || !companies.some(c => String(c.id) === String(companyId))) {
          setCompanyId(String(companies[0].id));
        }
      } else {
        setCompanyId('');
      }

      if (initialContactId) {
        setContactPersonId(String(initialContactId));
      }
      setError('');
    }
  }, [isOpen, initialCompanyId, initialContactId, companies]);

  // Available contacts for selected company
  const companyContacts = contacts.filter(c => String(c.companyId) === String(companyId));

  // Set default contact if not set
  React.useEffect(() => {
    if (companyContacts.length > 0 && (!contactPersonId || !companyContacts.some(c => String(c.id) === String(contactPersonId)))) {
      setContactPersonId(String(companyContacts[0].id));
    }
  }, [companyId, companyContacts, contactPersonId]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId || !companyId.trim() || Number(companyId) <= 0) {
      setError('Please select an associated company.');
      return;
    }
    if (!title.trim()) {
      setError('Title / project topic is required.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onAddDeal({
        title: title.trim(),
        type,
        companyId,
        contactPersonId: contactPersonId || (companyContacts[0]?.id || ''),
        description: description.trim() || 'Work scope and inquiry evaluation.',
        dateReceived: getTodayStr(),
        status: 'New',
        priority,
        notes: notes.trim(),
        nextFollowUpDate,
      });

      setTitle('');
      setDescription('');
      setNotes('');
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create deal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-[#EB673E]" />
            <h3 className="font-display font-bold text-base text-slate-900">New Deal / Inquiry</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <SuggestiveCombobox
            label="Title / Project Topic"
            required
            value={title}
            onChange={setTitle}
            suggestions={COMMON_PROJECT_TITLES}
            placeholder="Select a project scope or type custom..."
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Company *</label>
              <select
                required
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Key Contact Person</label>
              <select
                value={contactPersonId}
                onChange={(e) => setContactPersonId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="">Unassigned</option>
                {companyContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.designation})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Inquiry / Deal Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as DealType)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="Inquiry">General Inquiry</option>
                <option value="Project Deal">Project Deal</option>
                <option value="Pilot Program">Pilot Program</option>
                <option value="Technical Audit">Technical Audit</option>
                <option value="Implementation">Implementation</option>
                <option value="Retainer">Retainer Service</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'High' | 'Medium' | 'Low')}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="High">High Priority</option>
                <option value="Medium">Medium Priority</option>
                <option value="Low">Low Priority</option>
              </select>
            </div>
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Description & Requirements</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is the client requesting or what work needs to be delivered?"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Target Next Outreach Date</label>
            <input
              type="date"
              value={nextFollowUpDate}
              onChange={(e) => setNextFollowUpDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#EB673E] hover:bg-[#d85830] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Creating...' : 'Create Deal / Inquiry'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 3B. EDIT DEAL / INQUIRY MODAL
// ----------------------------------------------------
interface EditDealModalProps {
  isOpen: boolean;
  onClose: () => void;
  deal: InquiryDeal | null;
  companies: Company[];
  contacts: ContactPerson[];
  onUpdateDeal: (dealId: string, data: Partial<InquiryDeal>) => Promise<boolean | void> | void;
}

export const EditDealModal: React.FC<EditDealModalProps> = ({
  isOpen,
  onClose,
  deal,
  companies,
  contacts,
  onUpdateDeal,
}) => {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DealType>('Inquiry');
  const [companyId, setCompanyId] = useState('');
  const [contactPersonId, setContactPersonId] = useState('');
  const [status, setStatus] = useState<DealStatus>('New');
  const [priority, setPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [lostReason, setLostReason] = useState('');
  const [closedDate, setClosedDate] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (deal) {
      setTitle(deal.title || '');
      setType(deal.type || 'Inquiry');
      setCompanyId(deal.companyId || (companies[0]?.id || ''));
      setContactPersonId(deal.contactPersonId || '');
      setStatus(deal.status || 'New');
      setPriority(deal.priority || 'Medium');
      setDescription(deal.description || '');
      setNotes(deal.notes || '');
      setLostReason(deal.lostReason || '');
      setClosedDate(deal.closedDate || '');
      setError('');
    }
  }, [deal, isOpen, companies]);

  const companyContacts = contacts.filter(c => c.companyId === companyId);

  if (!isOpen || !deal) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onUpdateDeal(deal.id, {
        title: title.trim(),
        type,
        companyId,
        contactPersonId: contactPersonId || '',
        status,
        priority,
        description: description.trim(),
        notes: notes.trim(),
        lostReason: status === 'Lost' ? lostReason.trim() : undefined,
        closedDate: status === 'Closed' ? (closedDate || getTodayStr()) : undefined,
      });
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to update deal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-[#088395]" />
            <h3 className="font-display font-bold text-base text-slate-900">Edit Deal / Inquiry</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <SuggestiveCombobox
            label="Title / Project Scope"
            required
            value={title}
            onChange={setTitle}
            suggestions={COMMON_PROJECT_TITLES}
            placeholder="Select a project scope or type custom..."
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Company</label>
              <select
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Contact Person</label>
              <select
                value={contactPersonId}
                onChange={(e) => setContactPersonId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="">Unassigned</option>
                {companyContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as DealType)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="Inquiry">General Inquiry</option>
                <option value="Project Deal">Project Deal</option>
                <option value="Pilot Program">Pilot Program</option>
                <option value="Technical Audit">Technical Audit</option>
                <option value="Implementation">Implementation</option>
                <option value="Retainer">Retainer Service</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as DealStatus)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="New">New</option>
                <option value="In Progress">In Progress</option>
                <option value="Follow-Up Required">Follow-Up Required</option>
                <option value="Closed">Closed / Delivered</option>
                <option value="Lost">Lost / Cancelled</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'High' | 'Medium' | 'Low')}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>

          {status === 'Lost' && (
            <SuggestiveCombobox
              label="Reason for Lost Deal"
              required
              value={lostReason}
              onChange={setLostReason}
              suggestions={COMMON_LOST_REASONS}
              placeholder="Select reason or type custom details..."
            />
          )}

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#088395] hover:bg-[#077080] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Updating...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 4. LOG / COMPLETE FOLLOW-UP MODAL (WITH ADVANCE SEQUENCE)
// ----------------------------------------------------
interface CompleteFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  followUp: FollowUpRecord | null;
  onCompleteFollowUp: (
    followUpId: string,
    outcome: string,
    notes: string,
    scheduleNext: boolean,
    nextDate?: string
  ) => Promise<boolean | void> | void;
}

export const CompleteFollowUpModal: React.FC<CompleteFollowUpModalProps> = ({
  isOpen,
  onClose,
  followUp,
  onCompleteFollowUp,
}) => {
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [scheduleNext, setScheduleNext] = useState(true);
  const [nextDate, setNextDate] = useState(() => getFutureDateStr(5));
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen || !followUp) return null;

  const nextSeq = advanceSequence(followUp.sequence);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError('');

    try {
      await onCompleteFollowUp(
        followUp.id,
        outcome.trim() || 'Touchpoint completed successfully.',
        notes.trim() || followUp.notes,
        scheduleNext,
        scheduleNext ? nextDate : undefined
      );
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to complete follow-up.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-[#088395]" />
            <div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Log Completed {followUp.sequence}
              </h3>
              <span className="text-[11px] text-slate-500">Record touchpoint outcome and sequence progression</span>
            </div>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/80">
            <div className="text-[11px] font-semibold text-slate-500 uppercase">Current Touchpoint</div>
            <div className="font-semibold text-slate-900 mt-0.5">{followUp.sequence} via {followUp.channel}</div>
            <p className="text-slate-600 mt-1">{followUp.notes}</p>
          </div>

          <SuggestiveCombobox
            label="Touchpoint Outcome / Summary"
            required
            value={outcome}
            onChange={setOutcome}
            suggestions={COMMON_FOLLOW_UP_OUTCOMES}
            placeholder="Select quick outcome template or type custom notes..."
          />

          {/* Sequence Progression Option */}
          <div className="p-3.5 bg-teal-50/50 rounded-xl border border-teal-200/80 space-y-2.5">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="scheduleNext"
                checked={scheduleNext}
                onChange={(e) => setScheduleNext(e.target.checked)}
                className="w-4 h-4 text-[#088395] rounded border-slate-300"
              />
              <label htmlFor="scheduleNext" className="font-semibold text-slate-800 cursor-pointer">
                Automatically schedule next stage: <strong className="text-[#088395]">{nextSeq}</strong>
              </label>
            </div>

            {scheduleNext && (
              <div className="pl-6 pt-1">
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Next Follow-Up Date ({nextSeq})
                </label>
                <input
                  type="date"
                  value={nextDate}
                  onChange={(e) => setNextDate(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                />
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#088395] hover:bg-[#077080] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Saving...' : 'Complete & Save Record'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 5. SCHEDULE NEW FOLLOW-UP MODAL
// ----------------------------------------------------
interface ScheduleFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  companies: Company[];
  contacts: ContactPerson[];
  deals: InquiryDeal[];
  initialCompanyId?: string;
  initialDealId?: string;
  initialContactId?: string;
  onScheduleFollowUp: (record: Omit<FollowUpRecord, 'id' | 'status'>) => Promise<boolean | void> | void;
  onQuickAddCompany?: (name: string, industry?: string) => Promise<Company>;
  onQuickAddDeal?: (title: string, companyId: string, dealType?: string) => Promise<InquiryDeal>;
}

export const ScheduleFollowUpModal: React.FC<ScheduleFollowUpModalProps> = ({
  isOpen,
  onClose,
  companies,
  contacts,
  deals,
  initialCompanyId,
  initialDealId,
  initialContactId,
  onScheduleFollowUp,
  onQuickAddCompany,
  onQuickAddDeal,
}) => {
  const [companyMode, setCompanyMode] = useState<'existing' | 'new'>('existing');
  const [selectedCompanyId, setSelectedCompanyId] = useState(initialCompanyId || '');
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyIndustry, setNewCompanyIndustry] = useState('');

  const [dealMode, setDealMode] = useState<'none' | 'existing' | 'new'>('none');
  const [selectedDealId, setSelectedDealId] = useState(initialDealId || '');
  const [newDealTitle, setNewDealTitle] = useState('');
  const [newDealType, setNewDealType] = useState<DealType>('Inquiry');
  const [customDealTitle, setCustomDealTitle] = useState('');

  const [selectedContactId, setSelectedContactId] = useState(initialContactId || '');
  const [sequence, setSequence] = useState<FollowUpSequence>('First Follow-Up');
  const [channel, setChannel] = useState<any>('Phone Call');
  const [performedBy, setPerformedBy] = useState('Account Lead');
  const [scheduledDate, setScheduledDate] = useState(() => getFutureDateStr(3));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      let resolvedCompanyId = initialCompanyId || '';
      let resolvedDealId = initialDealId || '';
      let resolvedContactId = initialContactId || '';

      if (initialDealId) {
        const foundDeal = deals.find(d => String(d.id) === String(initialDealId));
        if (foundDeal) {
          resolvedDealId = String(foundDeal.id);
          if (!resolvedCompanyId) resolvedCompanyId = String(foundDeal.companyId);
          if (!resolvedContactId && foundDeal.contactPersonId) resolvedContactId = String(foundDeal.contactPersonId);
        }
      }

      if (!resolvedCompanyId && companies.length > 0) {
        resolvedCompanyId = String(companies[0].id);
      }

      setSelectedCompanyId(resolvedCompanyId);
      setSelectedDealId(resolvedDealId);
      setSelectedContactId(resolvedContactId);
      setCompanyMode(companies.length === 0 ? 'new' : 'existing');
      setDealMode(resolvedDealId ? 'existing' : 'none');
      setNewCompanyName('');
      setNewCompanyIndustry('');
      setNewDealTitle('');
      setNewDealType('Inquiry');
      setCustomDealTitle('');
      setError('');
    }
  }, [isOpen, initialCompanyId, initialDealId, initialContactId, companies, deals]);

  if (!isOpen) return null;

  const currentDeal = deals.find(d => String(d.id) === String(selectedDealId));
  const company = companies.find(c => String(c.id) === String(selectedCompanyId));
  const availableDeals = deals.filter(d => !selectedCompanyId || String(d.companyId) === String(selectedCompanyId));
  const availableContacts = contacts.filter(c => !selectedCompanyId || String(c.companyId) === String(selectedCompanyId));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError('');

    try {
      let targetCompanyId = selectedCompanyId;
      let targetCompanyName = company?.name || '';

      // 1. If New Company Mode, create company first
      if (companyMode === 'new') {
        const trimmedName = newCompanyName.trim();
        if (!trimmedName) {
          setError('Please enter a company name.');
          setIsSubmitting(false);
          return;
        }

        const duplicate = companies.find(
          c => c.name.toLowerCase().trim() === trimmedName.toLowerCase()
        );
        if (duplicate) {
          targetCompanyId = duplicate.id;
          targetCompanyName = duplicate.name;
        } else if (onQuickAddCompany) {
          const created = await onQuickAddCompany(trimmedName, newCompanyIndustry.trim() || undefined);
          targetCompanyId = created.id;
          targetCompanyName = created.name;
        } else {
          const created = await companyApi.createCompany({
            name: trimmedName,
            industry: newCompanyIndustry.trim() || undefined,
            relationship_status: 'active',
          });
          targetCompanyId = created.id;
          targetCompanyName = created.name;
        }
      }

      if (!targetCompanyId) {
        setError('Please select or create an associated company.');
        setIsSubmitting(false);
        return;
      }

      // 2. If New Deal Mode, create deal
      let targetDealId: string | undefined = undefined;
      let targetDealTitle: string | undefined = undefined;

      if (dealMode === 'new') {
        const trimmedDealTitle = newDealTitle.trim();
        if (!trimmedDealTitle) {
          setError('Please enter a deal title or switch to "No Deal".');
          setIsSubmitting(false);
          return;
        }

        if (onQuickAddDeal) {
          const createdDeal = await onQuickAddDeal(trimmedDealTitle, targetCompanyId, newDealType);
          targetDealId = createdDeal.id;
          targetDealTitle = createdDeal.title;
        } else {
          const created = await dealApi.createDeal({
            company_id: Number(targetCompanyId),
            title: trimmedDealTitle,
            deal_type: newDealType,
            status: 'New',
            priority: 'Medium',
          });
          targetDealId = created.id;
          targetDealTitle = created.title;
        }
      } else if (dealMode === 'existing' && selectedDealId) {
        const found = deals.find(d => String(d.id) === String(selectedDealId));
        if (found) {
          targetDealId = found.id;
          targetDealTitle = found.title;
        }
      }

      // 3. Schedule the Follow-Up
      const defaultNotes = targetDealTitle
        ? `Follow-up regarding ${targetDealTitle}`
        : (customDealTitle.trim() ? `Follow-up: ${customDealTitle.trim()}` : `General follow-up with ${targetCompanyName}`);

      await onScheduleFollowUp({
        inquiryDealId: targetDealId,
        customDealTitle: customDealTitle.trim() || targetDealTitle,
        companyId: targetCompanyId,
        contactPersonId: selectedContactId || undefined,
        sequence,
        channel,
        scheduledDate,
        performedBy: performedBy.trim() || 'Account Lead',
        notes: notes.trim() || defaultNotes,
      });

      setNotes('');
      setCustomDealTitle('');
      setNewCompanyName('');
      setNewCompanyIndustry('');
      setNewDealTitle('');
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to complete creation and schedule follow-up.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-[#EB673E]" />
            <h3 className="font-display font-bold text-base text-slate-900">Schedule Follow-Up</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          {/* Associated Company Header & Mode Selector */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-semibold text-slate-700">Associated Company *</label>
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setCompanyMode('existing')}
                  className={`px-2 py-0.5 rounded transition-all ${
                    companyMode === 'existing'
                      ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Select Existing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompanyMode('new');
                    setSelectedDealId('');
                    if (dealMode === 'existing') setDealMode('none');
                  }}
                  className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 ${
                    companyMode === 'new'
                      ? 'bg-[#088395] text-white shadow-2xs font-semibold'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  <span>+ New Company</span>
                </button>
              </div>
            </div>

            {companyMode === 'existing' ? (
              <select
                required
                value={selectedCompanyId}
                onChange={(e) => {
                  const newCompId = e.target.value;
                  setSelectedCompanyId(newCompId);
                  const compDeals = deals.filter(d => String(d.companyId) === String(newCompId));
                  if (!compDeals.some(d => String(d.id) === String(selectedDealId))) {
                    setSelectedDealId('');
                  }
                  const compContacts = contacts.filter(c => String(c.companyId) === String(newCompId));
                  if (!compContacts.some(c => String(c.id) === String(selectedContactId))) {
                    setSelectedContactId('');
                  }
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="" disabled>Select Associated Company...</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.industry ? `(${c.industry})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="p-3 bg-teal-50/50 border border-teal-200/80 rounded-xl space-y-2.5">
                <div className="flex items-center gap-1.5 text-teal-800 font-semibold text-[11px]">
                  <Building2 className="w-3.5 h-3.5 text-[#088395]" />
                  <span>Create & Link New Company</span>
                </div>
                <div>
                  <label className="font-medium text-slate-700 block mb-1">Company Name *</label>
                  <input
                    type="text"
                    required={companyMode === 'new'}
                    value={newCompanyName}
                    onChange={(e) => setNewCompanyName(e.target.value)}
                    placeholder="e.g. Acme Technologies Inc."
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  />
                </div>
                <div>
                  <label className="font-medium text-slate-700 block mb-1">Industry / Sector (Optional)</label>
                  <SuggestiveCombobox
                    value={newCompanyIndustry}
                    onChange={setNewCompanyIndustry}
                    suggestions={COMMON_INDUSTRIES}
                    placeholder="Select or enter industry..."
                  />
                </div>
              </div>
            )}
          </div>

          {/* Deal / Inquiry Section */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-semibold text-slate-700">
                Deal / Inquiry <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setDealMode('none');
                    setSelectedDealId('');
                  }}
                  className={`px-2 py-0.5 rounded transition-all ${
                    dealMode === 'none'
                      ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  No Deal
                </button>
                {companyMode === 'existing' && availableDeals.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDealMode('existing');
                      if (!selectedDealId && availableDeals.length > 0) {
                        setSelectedDealId(String(availableDeals[0].id));
                      }
                    }}
                    className={`px-2 py-0.5 rounded transition-all ${
                      dealMode === 'existing'
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Existing ({availableDeals.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDealMode('new');
                    setSelectedDealId('');
                  }}
                  className={`px-2 py-0.5 rounded transition-all flex items-center gap-1 ${
                    dealMode === 'new'
                      ? 'bg-[#EB673E] text-white shadow-2xs font-semibold'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  <span>+ New Deal</span>
                </button>
              </div>
            </div>

            {dealMode === 'existing' && companyMode === 'existing' ? (
              <select
                value={selectedDealId}
                onChange={(e) => {
                  const newDealId = e.target.value;
                  setSelectedDealId(newDealId);
                  if (newDealId) {
                    const foundDeal = deals.find(d => String(d.id) === String(newDealId));
                    if (foundDeal?.contactPersonId) {
                      setSelectedContactId(String(foundDeal.contactPersonId));
                    }
                  }
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="">(None - General Outreach / Direct Check-In)</option>
                {availableDeals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} ({d.status || 'Active'})
                  </option>
                ))}
              </select>
            ) : dealMode === 'new' ? (
              <div className="p-3 bg-amber-50/50 border border-amber-200/80 rounded-xl space-y-2.5">
                <div className="flex items-center gap-1.5 text-amber-900 font-semibold text-[11px]">
                  <Briefcase className="w-3.5 h-3.5 text-[#EB673E]" />
                  <span>Create New Deal for this Company</span>
                </div>
                <div>
                  <label className="font-medium text-slate-700 block mb-1">Deal Title *</label>
                  <input
                    type="text"
                    required={dealMode === 'new'}
                    value={newDealTitle}
                    onChange={(e) => setNewDealTitle(e.target.value)}
                    placeholder="e.g. Website Modernization, Cloud Migration"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  />
                </div>
                <div>
                  <label className="font-medium text-slate-700 block mb-1">Deal Type</label>
                  <select
                    value={newDealType}
                    onChange={(e) => setNewDealType(e.target.value as DealType)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  >
                    <option value="Inquiry">Inquiry</option>
                    <option value="Project Deal">Project Deal</option>
                    <option value="Pilot Program">Pilot Program</option>
                    <option value="Technical Audit">Technical Audit</option>
                    <option value="Implementation">Implementation</option>
                    <option value="Retainer">Retainer</option>
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <input
                  type="text"
                  value={customDealTitle}
                  onChange={(e) => setCustomDealTitle(e.target.value)}
                  placeholder="Optional Subject / Purpose (e.g. Quarterly Review, Check-In)..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
                />
              </div>
            )}
          </div>

          {/* Associated Contact Person (Optional) */}
          {companyMode === 'existing' && availableContacts.length > 0 && (
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Associated Contact Person <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <select
                value={selectedContactId}
                onChange={(e) => setSelectedContactId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="">(No specific contact / Primary on file)</option>
                {availableContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.designation ? `(${c.designation})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Follow-Up Sequence *</label>
              <select
                value={sequence}
                onChange={(e) => setSequence(e.target.value as FollowUpSequence)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="First Follow-Up">First Follow-Up</option>
                <option value="Second Follow-Up">Second Follow-Up</option>
                <option value="Third Follow-Up">Third Follow-Up</option>
                <option value="Additional Follow-Up">Additional Follow-Up</option>
              </select>
            </div>

            <SuggestiveCombobox
              label="Communication Channel"
              value={channel}
              onChange={(val) => setChannel(val)}
              suggestions={COMMON_CHANNELS}
              placeholder="Select channel or type custom..."
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Scheduled Date *</label>
              <input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>

            <SuggestiveCombobox
              label="Responsible Lead"
              value={performedBy}
              onChange={setPerformedBy}
              suggestions={COMMON_PERFORMED_BY}
              placeholder="Select role or type name..."
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Action Agenda & Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What points need to be discussed during this touchpoint?"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#EB673E] hover:bg-[#d85830] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {isSubmitting
                  ? companyMode === 'new'
                    ? 'Creating & Scheduling...'
                    : 'Saving...'
                  : companyMode === 'new'
                  ? 'Create Company & Schedule'
                  : 'Save Scheduled Follow-Up'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 5.5 EDIT FOLLOW-UP MODAL
// ----------------------------------------------------
interface EditFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  followUp: FollowUpRecord | null;
  companies: Company[];
  contacts: ContactPerson[];
  deals: InquiryDeal[];
  onUpdateFollowUp: (followUpId: string, data: FollowUpUpdateInput) => Promise<boolean | void> | void;
}

export const EditFollowUpModal: React.FC<EditFollowUpModalProps> = ({
  isOpen,
  onClose,
  followUp,
  companies,
  contacts,
  deals,
  onUpdateFollowUp,
}) => {
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [selectedDealId, setSelectedDealId] = useState('');
  const [customDealTitle, setCustomDealTitle] = useState('');
  const [selectedContactId, setSelectedContactId] = useState('');
  const [sequence, setSequence] = useState<FollowUpSequence>('First Follow-Up');
  const [status, setStatus] = useState<FollowUpStatus>('Pending');
  const [channel, setChannel] = useState<any>('Phone Call');
  const [performedBy, setPerformedBy] = useState('Account Lead');
  const [scheduledDate, setScheduledDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && followUp) {
      setSelectedCompanyId(followUp.companyId || '');
      setSelectedDealId(followUp.inquiryDealId || '');
      setCustomDealTitle(followUp.customDealTitle || '');
      setSelectedContactId(followUp.contactPersonId || '');
      setSequence(followUp.sequence || 'First Follow-Up');
      setStatus(followUp.status || 'Pending');
      setChannel(followUp.channel || 'Phone Call');
      setPerformedBy(followUp.performedBy || 'Account Lead');
      setScheduledDate(followUp.scheduledDate || '');
      setNotes(followUp.notes || '');
      setError('');
    }
  }, [isOpen, followUp]);

  if (!isOpen || !followUp) return null;

  const availableDeals = deals.filter(d => !selectedCompanyId || String(d.companyId) === String(selectedCompanyId));
  const availableContacts = contacts.filter(c => !selectedCompanyId || String(c.companyId) === String(selectedCompanyId));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduledDate) {
      setError('Scheduled date is required.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onUpdateFollowUp(followUp.id, {
        company_id: selectedCompanyId ? Number(selectedCompanyId) : undefined,
        inquiry_deal_id: selectedDealId ? Number(selectedDealId) : null,
        custom_deal_title: customDealTitle.trim() || null,
        contact_person_id: selectedContactId ? Number(selectedContactId) : null,
        sequence,
        status,
        channel,
        scheduled_date: scheduledDate,
        performed_by: performedBy.trim() || 'Account Lead',
        notes: notes.trim() || undefined,
      });

      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to update follow-up.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <Edit className="w-5 h-5 text-[#088395]" />
            <h3 className="font-display font-bold text-base text-slate-900">Edit Scheduled Follow-Up</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          {/* Associated Company */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Associated Company *</label>
            <select
              required
              value={selectedCompanyId}
              onChange={(e) => {
                const newCompId = e.target.value;
                setSelectedCompanyId(newCompId);
                const compDeals = deals.filter(d => String(d.companyId) === String(newCompId));
                if (!compDeals.some(d => String(d.id) === String(selectedDealId))) {
                  setSelectedDealId('');
                }
                const compContacts = contacts.filter(c => String(c.companyId) === String(newCompId));
                if (!compContacts.some(c => String(c.id) === String(selectedContactId))) {
                  setSelectedContactId('');
                }
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.industry ? `(${c.industry})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Deal / Inquiry */}
          <div>
            <label className="font-semibold text-slate-700 block mb-1">
              Select Deal / Inquiry <span className="text-slate-400 font-normal">(Optional)</span>
            </label>
            <select
              value={selectedDealId}
              onChange={(e) => {
                const newDealId = e.target.value;
                setSelectedDealId(newDealId);
                if (newDealId) {
                  const foundDeal = deals.find(d => String(d.id) === String(newDealId));
                  if (foundDeal?.contactPersonId) {
                    setSelectedContactId(String(foundDeal.contactPersonId));
                  }
                }
              }}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            >
              <option value="">(None - General Follow-Up / Direct Outreach)</option>
              {availableDeals.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.status || 'Active'})
                </option>
              ))}
            </select>
          </div>

          {/* Subject / Topic if no deal */}
          {!selectedDealId && (
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Follow-Up Subject / Topic <span className="text-slate-400 font-normal">(Manual Entry)</span>
              </label>
              <input
                type="text"
                value={customDealTitle}
                onChange={(e) => setCustomDealTitle(e.target.value)}
                placeholder="e.g. Quarterly Review, Contract Renewal, General Check-In..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>
          )}

          {/* Contact Person */}
          {availableContacts.length > 0 && (
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Associated Contact Person <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <select
                value={selectedContactId}
                onChange={(e) => setSelectedContactId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="">(No specific contact / Primary on file)</option>
                {availableContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.designation ? `(${c.designation})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Sequence & Status */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Follow-Up Sequence *</label>
              <select
                value={sequence}
                onChange={(e) => setSequence(e.target.value as FollowUpSequence)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="First Follow-Up">First Follow-Up</option>
                <option value="Second Follow-Up">Second Follow-Up</option>
                <option value="Third Follow-Up">Third Follow-Up</option>
                <option value="Additional Follow-Up">Additional Follow-Up</option>
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Status *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as FollowUpStatus)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="Pending">Pending</option>
                <option value="Rescheduled">Rescheduled</option>
                <option value="Overdue">Overdue</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
          </div>

          {/* Channel & Scheduled Date */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Scheduled Due Date *</label>
              <input
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>

            <SuggestiveCombobox
              label="Communication Channel"
              value={channel}
              onChange={(val) => setChannel(val)}
              suggestions={COMMON_CHANNELS}
              placeholder="Select channel..."
            />
          </div>

          <div>
            <SuggestiveCombobox
              label="Responsible Lead"
              value={performedBy}
              onChange={setPerformedBy}
              suggestions={COMMON_PERFORMED_BY}
              placeholder="Select role or type name..."
            />
          </div>

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Action Agenda & Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What points need to be discussed during this touchpoint?"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#088395] hover:bg-[#077282] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Updating...' : 'Update Follow-Up'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 6. LOG INTERACTION / TIMELINE ENTRY MODAL
// ----------------------------------------------------
interface LogInteractionModalProps {
  isOpen: boolean;
  onClose: () => void;
  companies: Company[];
  contacts: ContactPerson[];
  initialCompanyId?: string;
  onLogInteraction: (entry: {
    companyId: string;
    contactPersonId: string;
    type: any;
    title: string;
    details: string;
    date: string;
  }) => Promise<boolean | void> | void;
}

export const LogInteractionModal: React.FC<LogInteractionModalProps> = ({
  isOpen,
  onClose,
  companies,
  contacts,
  initialCompanyId,
  onLogInteraction,
}) => {
  const [companyId, setCompanyId] = useState(initialCompanyId || '');
  const [contactPersonId, setContactPersonId] = useState('');
  const [type, setType] = useState('Status Update');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [date, setDate] = useState(() => getTodayStr());
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  React.useEffect(() => {
    if (isOpen) {
      if (initialCompanyId && companies.some(c => String(c.id) === String(initialCompanyId))) {
        setCompanyId(String(initialCompanyId));
      } else if (companies.length > 0) {
        if (!companyId || !companies.some(c => String(c.id) === String(companyId))) {
          setCompanyId(String(companies[0].id));
        }
      } else {
        setCompanyId('');
      }
      setError('');
    }
  }, [isOpen, initialCompanyId, companies]);

  const companyContacts = contacts.filter(c => String(c.companyId) === String(companyId));

  React.useEffect(() => {
    if (companyContacts.length > 0 && (!contactPersonId || !companyContacts.some(c => String(c.id) === String(contactPersonId)))) {
      setContactPersonId(String(companyContacts[0].id));
    }
  }, [companyId, companyContacts, contactPersonId]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyId || !companyId.trim() || Number(companyId) <= 0) {
      setError('Please select an associated company.');
      return;
    }
    if (!title.trim()) {
      setError('Title / Headline is required.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      await onLogInteraction({
        companyId,
        contactPersonId: contactPersonId || (companyContacts[0]?.id || ''),
        type,
        title: title.trim(),
        details: details.trim() || 'Interaction recorded.',
        date,
      });

      setTitle('');
      setDetails('');
      setError('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to log interaction.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#088395]" />
            <h3 className="font-display font-bold text-base text-slate-900">Log Historical Touchpoint / Milestone</h3>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="p-1.5 text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Company</label>
              <select
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Contact Person</label>
              <select
                value={contactPersonId}
                onChange={(e) => setContactPersonId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="">None</option>
                {companyContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.designation})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <SuggestiveCombobox
              label="Touchpoint Type"
              value={type}
              onChange={setType}
              suggestions={COMMON_INTERACTION_TYPES}
              placeholder="Select or type custom..."
            />

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              />
            </div>
          </div>

          <SuggestiveCombobox
            label="Headline / Title"
            required
            value={title}
            onChange={setTitle}
            suggestions={[
              'Initial Discovery Call',
              'Technical Architecture Review',
              'Scope & Milestone Sign-Off',
              'Weekly Status Sync',
              'Executive Briefing',
              'Proposal & Pricing Walkthrough',
              'Contract & Terms Review',
              'Deliverable Handoff & Acceptance',
            ]}
            placeholder="Select a headline or type custom title..."
          />

          <div>
            <label className="font-semibold text-slate-700 block mb-1">Details & Outcomes</label>
            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Summary of conversation, key deliverables discussed..."
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-[#088395] hover:bg-[#077080] rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Logging...' : 'Save Touchpoint Log'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ----------------------------------------------------
// 7. EXPORT DEALS & INQUIRIES MODAL
// ----------------------------------------------------
const ALL_DEAL_COLUMNS = [
  'id', 'title', 'deal_type', 'status', 'priority', 'date_received',
  'company_name', 'contact_name', 'contact_designation', 'contact_email', 'contact_phone',
  'current_follow_up_stage', 'next_follow_up_date', 'closed_date', 'lost_reason',
  'description', 'notes'
];

const COLUMN_CATEGORIES = [
  {
    id: 'deal_info',
    name: 'Deal Information',
    columns: [
      { id: 'id', label: 'Deal ID' },
      { id: 'title', label: 'Title' },
      { id: 'deal_type', label: 'Deal Type' },
      { id: 'status', label: 'Current Status' },
      { id: 'priority', label: 'Priority' },
      { id: 'date_received', label: 'Date Received' },
    ],
  },
  {
    id: 'company_contact',
    name: 'Company & Contact',
    columns: [
      { id: 'company_name', label: 'Company Name' },
      { id: 'contact_name', label: 'Contact Person' },
      { id: 'contact_designation', label: 'Designation' },
      { id: 'contact_email', label: 'Contact Email' },
      { id: 'contact_phone', label: 'Contact Phone' },
    ],
  },
  {
    id: 'lifecycle',
    name: 'Follow-Up & Lifecycle',
    columns: [
      { id: 'current_follow_up_stage', label: 'Follow-Up Stage' },
      { id: 'next_follow_up_date', label: 'Next Due Date' },
      { id: 'closed_date', label: 'Closed Date' },
      { id: 'lost_reason', label: 'Lost Reason' },
    ],
  },
  {
    id: 'notes_context',
    name: 'Notes & Context',
    columns: [
      { id: 'description', label: 'Description' },
      { id: 'notes', label: 'Internal Notes' },
    ],
  },
];

const PRESETS = [
  {
    id: 'all',
    label: 'All Columns',
    columns: ALL_DEAL_COLUMNS,
  },
  {
    id: 'overview',
    label: 'Executive Overview',
    columns: ['title', 'company_name', 'deal_type', 'status', 'priority', 'date_received', 'next_follow_up_date'],
  },
  {
    id: 'outreach',
    label: 'Contact Outreach',
    columns: ['title', 'company_name', 'contact_name', 'contact_designation', 'contact_email', 'contact_phone', 'next_follow_up_date'],
  },
  {
    id: 'lifecycle',
    label: 'Lifecycle & Due Dates',
    columns: ['title', 'company_name', 'status', 'current_follow_up_stage', 'next_follow_up_date', 'closed_date', 'lost_reason'],
  },
];

interface ExportDealsModalProps {
  isOpen: boolean;
  onClose: () => void;
  companies: Company[];
  currentFilteredCount: number;
  currentFilters: {
    status: 'all' | DealStatus;
    dealType: 'all' | DealType;
    searchQuery: string;
  };
  onExport: (params: {
    company_id?: string;
    status?: string;
    deal_type?: string;
    priority?: string;
    date_from?: string;
    date_to?: string;
    search?: string;
    columns?: string[];
    group_by?: string;
  }) => Promise<void>;
}

export const ExportDealsModal: React.FC<ExportDealsModalProps> = ({
  isOpen,
  onClose,
  companies,
  currentFilteredCount,
  currentFilters,
  onExport,
}) => {
  const [exportMode, setExportMode] = useState<'current' | 'custom'>('current');
  const [companyId, setCompanyId] = useState('all');
  const [status, setStatus] = useState<string>(currentFilters.status !== 'all' ? currentFilters.status : 'all');
  const [dealType, setDealType] = useState<string>(currentFilters.dealType !== 'all' ? currentFilters.dealType : 'all');
  const [priority, setPriority] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState(currentFilters.searchQuery || '');
  const [groupBy, setGroupBy] = useState<'none' | 'company' | 'status'>('none');
  
  // Custom columns state with local persistence
  const [selectedColumns, setSelectedColumns] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('relateflow_export_columns_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return ALL_DEAL_COLUMNS;
  });

  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setStatus(currentFilters.status !== 'all' ? currentFilters.status : 'all');
      setDealType(currentFilters.dealType !== 'all' ? currentFilters.dealType : 'all');
      setSearch(currentFilters.searchQuery || '');
      setError('');
    }
  }, [isOpen, currentFilters]);

  if (!isOpen) return null;

  const toggleColumn = (colId: string) => {
    setSelectedColumns((prev) => {
      const next = prev.includes(colId)
        ? prev.filter((id) => id !== colId)
        : [...prev, colId];
      try {
        localStorage.setItem('relateflow_export_columns_v2', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const toggleCategory = (catCols: { id: string }[]) => {
    const catColIds = catCols.map((c) => c.id);
    const allSelected = catColIds.every((id) => selectedColumns.includes(id));
    setSelectedColumns((prev) => {
      let next: string[];
      if (allSelected) {
        next = prev.filter((id) => !catColIds.includes(id));
      } else {
        const toAdd = catColIds.filter((id) => !prev.includes(id));
        next = [...prev, ...toAdd];
      }
      try {
        localStorage.setItem('relateflow_export_columns_v2', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const applyPreset = (cols: string[]) => {
    setSelectedColumns(cols);
    try {
      localStorage.setItem('relateflow_export_columns_v2', JSON.stringify(cols));
    } catch {}
  };

  const handleExportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedColumns.length === 0) {
      setError('Please select at least one column to export.');
      return;
    }

    setIsExporting(true);
    setError('');

    try {
      if (exportMode === 'current') {
        await onExport({
          status: currentFilters.status !== 'all' ? currentFilters.status : undefined,
          deal_type: currentFilters.dealType !== 'all' ? currentFilters.dealType : undefined,
          search: currentFilters.searchQuery.trim() || undefined,
          columns: selectedColumns,
          group_by: groupBy,
        });
      } else {
        await onExport({
          company_id: companyId !== 'all' ? companyId : undefined,
          status: status !== 'all' ? status : undefined,
          deal_type: dealType !== 'all' ? dealType : undefined,
          priority: priority !== 'all' ? priority : undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          search: search.trim() || undefined,
          columns: selectedColumns,
          group_by: groupBy,
        });
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to export deals to Excel.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto border border-slate-200 shadow-2xl p-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-50 text-emerald-700 rounded-lg border border-emerald-200">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-slate-900">Export Deals & Inquiries to Excel</h3>
              <p className="text-[11px] text-slate-500">Customize desired columns, filters, and row groupings</p>
            </div>
          </div>
          <button onClick={onClose} disabled={isExporting} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-lg text-xs flex items-center gap-2 border border-red-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Mode Selector */}
        <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg text-xs font-semibold mb-4">
          <button
            type="button"
            onClick={() => setExportMode('current')}
            className={`flex-1 py-1.5 rounded-md transition-all text-center cursor-pointer ${
              exportMode === 'current'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Quick Export (Current View: {currentFilteredCount} Deals)
          </button>
          <button
            type="button"
            onClick={() => setExportMode('custom')}
            className={`flex-1 py-1.5 rounded-md transition-all text-center cursor-pointer ${
              exportMode === 'custom'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Custom Filter Combinations
          </button>
        </div>

        <form onSubmit={handleExportSubmit} className="space-y-4 text-xs" noValidate>
          {exportMode === 'current' ? (
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between font-semibold text-slate-700">
                <span>Active Table Criteria:</span>
                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-mono text-[11px]">
                  {currentFilteredCount} deals matching
                </span>
              </div>
              <div className="text-slate-600 text-[11px] grid grid-cols-3 gap-2 pt-1">
                <div>Status: <strong className="text-slate-800">{currentFilters.status === 'all' ? 'All' : currentFilters.status}</strong></div>
                <div>Type: <strong className="text-slate-800">{currentFilters.dealType === 'all' ? 'All' : currentFilters.dealType}</strong></div>
                <div>Keyword: <strong className="text-slate-800">{currentFilters.searchQuery || 'None'}</strong></div>
              </div>
            </div>
          ) : (
            <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-3">
              <div className="font-semibold text-slate-800 text-xs border-b border-slate-200 pb-1 flex items-center justify-between">
                <span>Filter Deals Dataset</span>
                <span className="text-[11px] text-slate-500 font-normal">Leave blank or "All" for entire database</span>
              </div>

              {/* Associated Company */}
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Filter by Company</label>
                <select
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                >
                  <option value="all">All Companies (Every client)</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.industry ? `(${c.industry})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Status and Type Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Deal Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="New">New</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Follow-Up Required">Follow-Up Required</option>
                    <option value="Closed">Closed (Delivered)</option>
                    <option value="Lost">Lost / Cancelled</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Deal Type</label>
                  <select
                    value={dealType}
                    onChange={(e) => setDealType(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  >
                    <option value="all">All Types</option>
                    <option value="Inquiry">Inquiry</option>
                    <option value="Project Deal">Project Deal</option>
                    <option value="Annual Retainer">Annual Retainer</option>
                    <option value="Strategic Partnership">Strategic Partnership</option>
                    <option value="Technical Audit">Technical Audit</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              {/* Priority and Search */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  >
                    <option value="all">All Priorities</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Keyword</label>
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Title, notes..."
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  />
                </div>
              </div>

              {/* Date Received Range */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Date Received From</label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Date Received To</label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#088395]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* CUSTOMIZABLE COLUMNS SELECTOR */}
          <div className="border border-slate-200 rounded-xl p-3.5 space-y-3 bg-white">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <span className="font-semibold text-slate-900 text-xs">Choose Desired Columns & Groups</span>
                <span className="text-[11px] text-slate-500 ml-2">({selectedColumns.length} of {ALL_DEAL_COLUMNS.length} selected)</span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] uppercase font-semibold text-slate-400 mr-1">Presets:</span>
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPreset(p.columns)}
                    className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded transition-colors cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Categorized Column Groups Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {COLUMN_CATEGORIES.map((cat) => {
                const catColIds = cat.columns.map((c) => c.id);
                const allChecked = catColIds.every((id) => selectedColumns.includes(id));
                const someChecked = catColIds.some((id) => selectedColumns.includes(id)) && !allChecked;

                return (
                  <div key={cat.id} className="p-2.5 rounded-lg border border-slate-100 bg-slate-50/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 text-[11px]">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          ref={(el) => {
                            if (el) el.indeterminate = someChecked;
                          }}
                          onChange={() => toggleCategory(cat.columns)}
                          className="w-3.5 h-3.5 text-[#088395] rounded border-slate-300"
                        />
                        <span>{cat.name}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => toggleCategory(cat.columns)}
                        className="text-[10px] text-[#088395] hover:underline cursor-pointer"
                      >
                        {allChecked ? 'Clear' : 'All'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 pl-5">
                      {cat.columns.map((col) => {
                        const isChecked = selectedColumns.includes(col.id);
                        return (
                          <label key={col.id} className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-600 hover:text-slate-900">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleColumn(col.id)}
                              className="w-3 h-3 text-[#088395] rounded border-slate-300"
                            />
                            <span className="truncate">{col.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Excel Row Grouping Layout */}
            <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label className="font-semibold text-slate-700 text-xs">Excel Row Grouping:</label>
              <select
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as any)}
                className="px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-[#088395]"
              >
                <option value="none">Standard Flat Rows (No Grouping)</option>
                <option value="company">Group Rows by Associated Company</option>
                <option value="status">Group Rows by Deal Status</option>
              </select>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {selectedColumns.length === 0 ? (
                <span className="text-red-600 font-semibold">Select at least 1 column</span>
              ) : (
                `Ready to export ${selectedColumns.length} columns`
              )}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isExporting}
                className="px-3.5 py-2 font-semibold text-slate-600 hover:text-slate-900 rounded-lg disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isExporting || selectedColumns.length === 0}
                className="px-4 py-2 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Generating Excel...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Excel ({selectedColumns.length} Cols)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

