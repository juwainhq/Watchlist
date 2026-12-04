import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDownToLine, Check, FileUp, LoaderCircle} from 'lucide-react';
import {DEFAULT_MAL_IMPORT_SCOPE, MAX_MAL_FILE_SIZE, parseMalXml, planMalImport, importMalEntries} from './malImport.js';
import {links} from './links';

export default function MalImport({disabled, titlesReady, titles, onStart, onFinish}) {
  const [open, setOpen] = useState(false);
  const [parsed, setParsed] = useState(null);
  const [filename, setFilename] = useState('');
  const [scope, setScope] = useState(DEFAULT_MAL_IMPORT_SCOPE);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [report, setReport] = useState(null);
  const controller = useRef(null);
  const generation = useRef(0);
  const active = useRef(true);
  const reportRef = useRef(null);
  const plan = useMemo(() => parsed ? planMalImport(parsed, scope) : null, [parsed, scope]);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; generation.current++; controller.current?.abort(); };
  }, []);
  useEffect(() => { if (report) reportRef.current?.focus(); }, [report]);
  async function chooseFile(e) {
    const file = e.target.files?.[0];
    const current = ++generation.current;
    setParsed(null); setReport(null); setProgress(null); setError(''); setFilename(file?.name || '');
    if (!file) return;
    if (file.size > MAX_MAL_FILE_SIZE || !/\.xml$/i.test(file.name)) {
      setError('Choose an unzipped .xml anime export, up to 10 MB.'); return;
    }
    setReading(true);
    try {
      const data = parseMalXml(await file.text());
      if (active.current && current === generation.current) setParsed(data);
    } catch (e) { if (active.current && current === generation.current) setError(e.message); }
    finally { if (active.current && current === generation.current) setReading(false); }
  }
  async function runImport() {
    if (disabled || !titlesReady || running || !plan?.entries.length) return;
    const abort = new AbortController(); controller.current = abort;
    setRunning(true); setError(''); setReport(null); setProgress({completed:0,total:plan.entries.length,stage:'details',title:''}); onStart();
    try {
      const result = await importMalEntries(plan.entries, {existing:titles, signal:abort.signal, onProgress:value => { if (active.current) setProgress(value); }});
      if (active.current) setReport(result);
    } catch (e) { if (active.current) setError(e.message || 'The import could not start. Please retry.'); }
    finally {
      if (active.current) setRunning(false);
      onFinish();
      controller.current = null;
    }
  }
  const skipped = plan ? Object.values(plan.skipped).reduce((sum, n) => sum + n, 0) : 0;
  return <section className="admin-panel mal-import-panel" aria-labelledby="mal-import-heading">
    <div className="mal-import-heading"><div className="mal-import-icon"><ArrowDownToLine size={21} aria-hidden="true"/></div><div><h2 id="mal-import-heading">Bring your anime along.</h2><p>Sync from a MyAnimeList XML export. Anime artwork and details come from Jikan.</p></div><button type="button" className="admin-primary" aria-expanded={open} aria-controls="mal-import-content" disabled={disabled || running} onClick={()=>setOpen(value=>!value)}>{open ? 'Hide import' : 'Sync from MAL'} <FileUp size={15}/></button></div>
    {open && <div id="mal-import-content" className="mal-import-content">
      <p className="mal-import-intro">Jikan’s old username-list endpoint is discontinued. This export-based import needs no MAL login or API key.</p>
      <ol className="mal-import-steps"><li><a href="https://myanimelist.net/panel.php?go=export" target="_blank" rel="noreferrer">Export your anime list from MAL ↗</a></li><li>Unzip/decompress the download, then choose its <strong>.xml</strong> file below.</li><li>Review the scope and publish. Re-import a fresh export whenever your list changes.</li></ol>
      <div className="field-row"><label className="field-label">MAL anime XML export<input type="file" accept=".xml,application/xml,text/xml" disabled={disabled || running || reading} onChange={chooseFile} aria-describedby="mal-file-help"/></label><label className="field-label">Which watched anime?<select value={scope} disabled={disabled || running} onChange={e=>{setScope(e.target.value);setReport(null);}}><option value="started">All watched: completed, watching, on hold & dropped</option><option value="completed">Completed only</option></select></label></div>
      <p className="mal-import-help" id="mal-file-help">Maximum 10 MB. The XML is read locally; account details, comments, tags and dates are not uploaded. Only the selected titles and their public watchlist fields are saved.</p>
      {reading && <p role="status" className="lookup-status"><LoaderCircle size={14} className="spin"/> Reading export…</p>}
      {plan && <div className="mal-import-review">
        <h3>{plan.entries.length} anime ready to import{parsed.username ? ` from ${parsed.username}` : ''}</h3><p className="mal-import-help">{filename} · {parsed.total} entries in the export. All imported titles will be public under <strong>Anime</strong>.</p>
        <div className="mal-category-counts">{Object.entries(plan.groups).map(([group,count])=><span key={group}><strong>{count}</strong> {group}</span>)}</div>
        <p className="mal-score-map">Scored anime: 9–10 → Favorite · 7–8 → Liked · 5–6 → Decent · 1–4 → Disliked</p>
        <p className="mal-import-help">{plan.unscored} unscored anime included. For a score of 0 or no score: Completed → Liked · Watching → Liked · On Hold → Decent · Dropped → Disliked. The personal score stays blank.</p>
        <p className="mal-import-help">{skipped} skipped: {plan.skipped.status} outside the selected watch statuses (including plan-to-watch), {plan.skipped.invalid} invalid, {plan.skipped.duplicates} duplicate IDs. Entries are never skipped just because they are unscored.</p>
        <p className="mal-import-help">Matching MAL IDs are updated, never duplicated. Scores, watch status and My Take are refreshed; existing notes and artwork are kept. Nothing is deleted, including skipped titles.</p>
        {!titlesReady && <p className="mal-import-help" role="status">Wait for your published titles to load before importing. Retry the collection below if it could not load.</p>}
        {!running && <button type="button" className="admin-primary" disabled={disabled || !titlesReady || !plan.entries.length} onClick={runImport}>Import {plan.entries.length} anime <span>→</span></button>}
      </div>}
      {running && progress && <div className="mal-import-progress"><p role="status" aria-live="polite"><LoaderCircle size={15} className="spin"/> {progress.stage === 'stopping' ? 'Stopping… ' : ''}{progress.completed} / {progress.total} · {progress.stage === 'saving' ? 'Saving' : progress.stage === 'done' ? 'Imported' : 'Loading details for'} {progress.title}</p><progress value={progress.completed} max={progress.total}/><div><p className="mal-import-help">Jikan requests are paced to respect its free API limits. Already saved titles stay published if you stop.</p><button type="button" className="signout" disabled={controller.current?.signal.aborted} onClick={()=>{controller.current?.abort();setProgress(value=>({...value,stage:'stopping'}));}}>Stop import</button></div></div>}
      {error && <div className="admin-alert error" role="alert">{error}</div>}
      {report && <div className={`admin-alert mal-import-report ${report.failed.length || report.remaining || report.cancelled ? '' : 'success'}`} ref={reportRef} tabIndex={-1} role="status" aria-live="polite" aria-atomic="true">
        <Check size={18} aria-hidden="true"/><div><strong>{report.cancelled ? 'Import stopped.' : report.failed.length || report.remaining ? 'Import finished with some titles not saved.' : 'MAL import complete.'}</strong><p>{report.added} added · {report.updated} updated · {report.unchanged} unchanged · {report.failed.length} failed · {report.remaining} not attempted.</p>{report.failed.slice(0,3).map(item=><p className="mal-import-failure" key={item.malId}>{item.title}: {item.message}</p>)}{(report.failed.length > 0 || report.remaining > 0 || report.cancelled) && <p>Review the error and re-import this file to retry safely. Saved anime will not be duplicated.</p>}<a href={links.collection('Anime')}>View Anime in the collection ↗</a></div>
      </div>}
    </div>}
  </section>;
}
