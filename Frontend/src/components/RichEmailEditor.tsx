import React, { useState, useRef, useEffect } from 'react';
import { 
  Bold, 
  Italic, 
  Underline, 
  Strikethrough, 
  List, 
  ListOrdered, 
  Heading2, 
  Heading3, 
  Link as LinkIcon, 
  Quote, 
  Minus, 
  Code, 
  Eye, 
  Edit3, 
  Sparkles, 
  LayoutTemplate,
  MousePointerClick
} from 'lucide-react';

interface RichEmailEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minHeight?: string;
  sampleData?: {
    name?: string;
    company?: string;
    designation?: string;
    industry?: string;
    email?: string;
  };
}

export const RichEmailEditor: React.FC<RichEmailEditorProps> = ({
  value,
  onChange,
  placeholder = 'Write your email message here...',
  minHeight = '240px',
  sampleData = {
    name: 'Rajesh Sharma',
    company: 'Skyline Infrastructure & Developers',
    designation: 'Head of Site Procurement',
    industry: 'Real Estate & Civil Construction',
    email: 'r.sharma@skylinedev.com'
  }
}) => {
  // Mode: 'visual' (WYSIWYG) | 'html' (Source Code) | 'preview' (Live Rendered)
  const [editorMode, setEditorMode] = useState<'visual' | 'html' | 'preview'>('visual');
  const visualEditorRef = useRef<HTMLDivElement>(null);
  const isUpdatingRef = useRef(false);

  // Sync value from props to visual editor when not actively typing
  useEffect(() => {
    if (editorMode === 'visual' && visualEditorRef.current) {
      if (!isUpdatingRef.current) {
        // Convert plain text with newlines to paragraph HTML if not already HTML
        const htmlContent = value.includes('<') && value.includes('>')
          ? value
          : value.split('\n\n').map(p => `<p>${p.replace(/\n/g, '<br/>')}</p>`).join('');
        visualEditorRef.current.innerHTML = htmlContent;
      }
    }
  }, [value, editorMode]);

  // Handle changes in visual editor
  const handleVisualInput = () => {
    if (visualEditorRef.current) {
      isUpdatingRef.current = true;
      const html = visualEditorRef.current.innerHTML;
      onChange(html);
      setTimeout(() => {
        isUpdatingRef.current = false;
      }, 50);
    }
  };

  // Execute formatting command in visual mode
  const executeCommand = (command: string, arg?: string) => {
    if (editorMode !== 'visual') {
      setEditorMode('visual');
      setTimeout(() => {
        visualEditorRef.current?.focus();
        document.execCommand(command, false, arg);
        handleVisualInput();
      }, 50);
      return;
    }
    visualEditorRef.current?.focus();
    document.execCommand(command, false, arg);
    handleVisualInput();
  };

  // Insert Link
  const handleInsertLink = () => {
    const url = prompt('Enter destination URL (e.g. https://yourcompany.com or mailto:...):', 'https://');
    if (url) {
      executeCommand('createLink', url);
    }
  };

  // Insert Call to Action Button
  const handleInsertButton = () => {
    const text = prompt('Enter button label:', 'Schedule 10-Minute Call');
    if (!text) return;
    const url = prompt('Enter button link:', 'https://calendly.com');
    if (!url) return;

    const buttonHtml = `
      <p style="margin: 18px 0;">
        <a href="${url}" target="_blank" style="background-color: #088395; color: #ffffff; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 13px; display: inline-block; font-family: sans-serif;">
          ${text} &rarr;
        </a>
      </p>
    `;

    if (editorMode === 'html') {
      onChange(value + buttonHtml);
    } else {
      executeCommand('insertHTML', buttonHtml);
    }
  };

  // Insert Callout Box
  const handleInsertCallout = () => {
    const calloutHtml = `
      <div style="background-color: #F0FDF4; border-left: 4px solid #16A34A; padding: 12px 16px; margin: 16px 0; border-radius: 4px; font-size: 13px; color: #166534; font-family: sans-serif;">
        <strong>Key Project Highlight:</strong> Turnkey execution with verified milestone delivery and zero downtime.
      </div>
    `;
    if (editorMode === 'html') {
      onChange(value + calloutHtml);
    } else {
      executeCommand('insertHTML', calloutHtml);
    }
  };

  // Insert dynamic placeholder chip
  const handleInsertPlaceholder = (tag: string) => {
    const placeholderText = `{{${tag}}}`;
    if (editorMode === 'html') {
      onChange(value + placeholderText);
    } else if (editorMode === 'visual') {
      executeCommand('insertHTML', `<strong>${placeholderText}</strong> `);
    }
  };

  // Pre-made starter templates
  const handleLoadStarterLayout = (type: 'builder' | 'corporate' | 'letter') => {
    if (confirm('Load pre-designed HTML starter layout? (This will replace current editor content)')) {
      if (type === 'builder') {
        const layout = `
<p>Dear <strong>{{name}}</strong>,</p>

<p>I hope your ongoing site developments at <strong>{{company}}</strong> are progressing smoothly.</p>

<p>We specialize in turnkey technical solutions, digital site tracking, and materials procurement coordination tailored for high-volume builders and real estate developers.</p>

<div style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px 18px; margin: 16px 0;">
  <p style="margin: 0 0 8px 0; font-weight: bold; color: #1E293B;">Key Capabilities for {{company}} Sites:</p>
  <ul style="margin: 0; padding-left: 20px; color: #475569; font-size: 13px;">
    <li>End-to-end site milestone synchronization</li>
    <li>Dedicated procurement desk for developer specifications</li>
    <li>Verified quality assurances with transparent billing audit</li>
  </ul>
</div>

<p>Given your leadership as <strong>{{designation}}</strong>, could we schedule a brief 10-minute discovery call next Tuesday or Wednesday?</p>

<p style="margin: 18px 0;">
  <a href="https://calendly.com" target="_blank" style="background-color: #088395; color: #ffffff; padding: 10px 22px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 13px; display: inline-block;">
    Schedule 10-Min Site Discovery &rarr;
  </a>
</p>

<p>Warm regards,<br/><strong>Commercial & Alliances Desk</strong></p>
        `.trim();
        onChange(layout);
      } else if (type === 'corporate') {
        const layout = `
<p>Hi <strong>{{name}}</strong>,</p>

<p>I hope this email finds you well.</p>

<p>I am reaching out regarding <strong>{{company}}</strong>. We partner with enterprise leaders across the <strong>{{industry}}</strong> sector to modernize digital operations, automate cross-department workflows, and elevate system security.</p>

<div style="background-color: #EFF6FF; border-left: 4px solid #2563EB; padding: 12px 16px; margin: 16px 0; border-radius: 4px; font-size: 13px; color: #1E40AF;">
  <strong>Proven ROI:</strong> Over 40+ enterprise deployments delivered with zero operational interruption and 35% productivity gains.
</div>

<p>Understanding your role as <strong>{{designation}}</strong>, I would welcome an opportunity to briefly share relevant case studies.</p>

<p>Would you be open to an introductory conversation this week?</p>

<p>Best regards,<br/><strong>Enterprise Strategy Team</strong></p>
        `.trim();
        onChange(layout);
      } else {
        const layout = `
<p>Hello <strong>{{name}}</strong>,</p>

<p>Following up on our discussions regarding upcoming initiatives at <strong>{{company}}</strong>.</p>

<p>We have updated our service scope and project deliverables to align with your team's specific requirements.</p>

<p>Please let us know if you would like to review the updated portfolio or arrange a quick checkpoint call.</p>

<p>Sincerely,<br/><strong>Client Relations Team</strong></p>
        `.trim();
        onChange(layout);
      }
    }
  };

  // Interpolate sample data for live preview
  const getInterpolatedHtml = (htmlContent: string) => {
    return htmlContent
      .replace(/{{name}}/gi, sampleData.name || 'John Doe')
      .replace(/{{company}}/gi, sampleData.company || 'Acme Developers')
      .replace(/{{designation}}/gi, sampleData.designation || 'Project Director')
      .replace(/{{industry}}/gi, sampleData.industry || 'Infrastructure & Real Estate')
      .replace(/{{email}}/gi, sampleData.email || 'contact@example.com');
  };

  return (
    <div className="border border-slate-300 rounded-xl bg-white shadow-2xs overflow-hidden flex flex-col">
      {/* Top Header Toolbar */}
      <div className="p-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        
        {/* Left Side: Formatting Controls (when in visual mode) */}
        <div className="flex flex-wrap items-center gap-1">
          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => executeCommand('bold')}
              title="Bold (Ctrl+B)"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executeCommand('italic')}
              title="Italic (Ctrl+I)"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executeCommand('underline')}
              title="Underline (Ctrl+U)"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executeCommand('strikeThrough')}
              title="Strikethrough"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => executeCommand('formatBlock', '<h2>')}
              title="Heading 2 (Section Title)"
              className="px-2 py-1 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded font-bold cursor-pointer text-[11px]"
            >
              H2
            </button>
            <button
              type="button"
              onClick={() => executeCommand('formatBlock', '<h3>')}
              title="Heading 3 (Subheading)"
              className="px-2 py-1 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded font-bold cursor-pointer text-[11px]"
            >
              H3
            </button>
            <button
              type="button"
              onClick={() => executeCommand('formatBlock', '<p>')}
              title="Normal Paragraph"
              className="px-2 py-1 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer text-[11px]"
            >
              P
            </button>
          </div>

          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => executeCommand('insertUnorderedList')}
              title="Bulleted List"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executeCommand('insertOrderedList')}
              title="Numbered List"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleInsertLink}
              title="Insert Clickable Hyperlink"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <LinkIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleInsertButton}
              title="Insert Action Button"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer flex items-center gap-1 text-[11px] font-semibold"
            >
              <MousePointerClick className="w-3.5 h-3.5 text-[#088395]" />
              <span className="hidden sm:inline">CTA Button</span>
            </button>
            <button
              type="button"
              onClick={handleInsertCallout}
              title="Insert Highlight Callout Box"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <Quote className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executeCommand('insertHorizontalRule')}
              title="Insert Horizontal Divider Line"
              className="p-1.5 text-slate-700 hover:text-[#088395] hover:bg-slate-100 rounded cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Quick Starter Templates Dropdown */}
          <div className="relative group">
            <button
              type="button"
              className="px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
            >
              <LayoutTemplate className="w-3.5 h-3.5 text-[#088395]" />
              <span>Layout Presets</span>
            </button>
            <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 hidden group-hover:block group-focus-within:block z-30 space-y-1 text-left">
              <button
                type="button"
                onClick={() => handleLoadStarterLayout('builder')}
                className="w-full text-left px-2.5 py-1.5 text-xs text-slate-700 hover:bg-teal-50 hover:text-[#088395] rounded-lg transition-colors"
              >
                🏗️ Builder Site Proposal & Scope
              </button>
              <button
                type="button"
                onClick={() => handleLoadStarterLayout('corporate')}
                className="w-full text-left px-2.5 py-1.5 text-xs text-slate-700 hover:bg-teal-50 hover:text-[#088395] rounded-lg transition-colors"
              >
                🏢 Corporate IT & Digital Scope
              </button>
              <button
                type="button"
                onClick={() => handleLoadStarterLayout('letter')}
                className="w-full text-left px-2.5 py-1.5 text-xs text-slate-700 hover:bg-teal-50 hover:text-[#088395] rounded-lg transition-colors"
              >
                ✉️ Clean Modern Business Letter
              </button>
            </div>
          </div>
        </div>

        {/* Right Side: Mode Switcher (Visual vs HTML vs Live Rendered) */}
        <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
          <button
            type="button"
            onClick={() => setEditorMode('visual')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1 cursor-pointer ${
              editorMode === 'visual'
                ? 'bg-[#088395] text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            Visual
          </button>
          <button
            type="button"
            onClick={() => setEditorMode('html')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1 cursor-pointer ${
              editorMode === 'html'
                ? 'bg-[#088395] text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            &lt;&gt; HTML
          </button>
          <button
            type="button"
            onClick={() => setEditorMode('preview')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors flex items-center gap-1 cursor-pointer ${
              editorMode === 'preview'
                ? 'bg-[#088395] text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Rendered
          </button>
        </div>
      </div>

      {/* Dynamic Placeholder Insertion Chips Bar */}
      <div className="px-3 py-2 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 mr-1">
          <Sparkles className="w-3 h-3 text-[#088395]" />
          Insert Variable:
        </span>
        {['name', 'company', 'designation', 'industry', 'email'].map(tag => (
          <button
            key={tag}
            type="button"
            onClick={() => handleInsertPlaceholder(tag)}
            className="px-2 py-0.5 text-[11px] font-mono font-medium bg-white hover:bg-teal-50 text-[#088395] border border-slate-300 hover:border-teal-300 rounded transition-colors cursor-pointer shadow-2xs"
          >
            + &#123;&#123;{tag}&#125;&#125;
          </button>
        ))}
      </div>

      {/* Main Editing Surface */}
      <div className="relative flex-1 overflow-y-auto">
        {/* MODE 1: VISUAL WYSIWYG */}
        {editorMode === 'visual' && (
          <div
            ref={visualEditorRef}
            contentEditable
            onInput={handleVisualInput}
            onBlur={handleVisualInput}
            data-placeholder={placeholder}
            style={{ minHeight }}
            className="p-4 outline-none text-sm text-slate-800 leading-relaxed font-sans focus:ring-0 empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mb-1.5 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2.5 [&_a]:text-[#088395] [&_a]:underline"
          />
        )}

        {/* MODE 2: RAW HTML CODE */}
        {editorMode === 'html' && (
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            style={{ minHeight }}
            placeholder="Paste or write raw HTML code here..."
            className="w-full p-4 font-mono text-xs text-slate-800 bg-slate-900 text-slate-100 outline-none leading-relaxed border-none resize-y"
          />
        )}

        {/* MODE 3: LIVE RENDERED PREVIEW */}
        {editorMode === 'preview' && (
          <div className="p-5 bg-slate-50/50" style={{ minHeight }}>
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs max-w-2xl mx-auto space-y-3">
              <div className="border-b border-slate-100 pb-2 mb-3 text-xs text-slate-400 flex items-center justify-between">
                <span>Inbox Rendered Output (Simulated for {sampleData.name})</span>
                <span className="font-mono text-[10px] text-emerald-600 font-semibold">HTML Email</span>
              </div>
              <div 
                className="text-sm leading-relaxed text-slate-800 font-sans [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:mb-1.5 [&_p]:mb-2.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-2.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-2.5"
                dangerouslySetInnerHTML={{ __html: getInterpolatedHtml(value) }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Editor Status Bar */}
      <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-400">
        <span>Active Format: {editorMode === 'html' ? 'Raw HTML Source' : editorMode === 'preview' ? 'Rendered Inbox View' : 'Rich Text WYSIWYG'}</span>
        <span>HTML Email Template</span>
      </div>
    </div>
  );
};
