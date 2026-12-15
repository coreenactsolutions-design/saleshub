import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, ExternalLink, FileText, Printer } from 'lucide-react';

const PPTX_URL = '/exports/Flo360_Process_Flows_Presentation.pptx';
const HTML_URL = '/exports/Flo360_Process_Flows_Presentation.html';

export default function PresentationDeck() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const handlePrintPdf = () => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.focus();
      win.print();
    } else {
      window.print();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-slate-900 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Workspace
          </Link>
          <div>
            <h1 className="text-sm font-semibold text-white leading-tight">
              Flo360 (Peoplehub) — Functional Process Flows Presentation
            </h1>
            <p className="text-[11px] text-slate-400">
              12 widescreen slides · Architecture, CRM lifecycle, GST Order-to-Cash, Delivery, SLAs, AI &amp; Sync
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={HTML_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Standalone HTML
          </a>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <a
            href={PPTX_URL}
            download="Flo360_Process_Flows_Presentation.pptx"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export PowerPoint (.pptx)
          </a>
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        <iframe
          ref={iframeRef}
          src={HTML_URL}
          title="Flo360 Process Flows Presentation"
          className="w-full flex-1 border-0 min-h-[calc(100vh-58px)]"
        />
      </main>

      <footer className="px-5 py-2 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between text-[11px] text-slate-400 gap-2">
        <span className="inline-flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-teal-400" />
          Exported artifacts saved in <code>docs/Flo360_Process_Flows_Presentation.pptx</code> and <code>docs/Flo360_Process_Flows_Presentation.html</code>
        </span>
        <span>Use ← / → arrows to navigate slides · G for grid · F for fullscreen</span>
      </footer>
    </div>
  );
}
