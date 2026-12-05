import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowDownToLine, Check, FileUp, LoaderCircle, RotateCw} from 'lucide-react';
import {DEFAULT_MAL_IMPORT_SCOPE, MAX_MAL_FILE_SIZE, parseMalXml, planMalImport, importMalEntries, enrichMalEntries} from './malImport.js';
import {needsAnimeMetadata, needsAnimePoster} from './anime.js';
import {links} from './links';

function ImportProgress({label,progress,unit}) {
  const total = progress.total, completed = progress.completed;
  return <div className="mal-progress-meter"><div><strong>{label}</strong><span>{completed} / {total} {unit} · {Math.round(completed / Math.max(1,total) * 100)}%</span></div><progress aria-label={label} aria-valuetext={`${completed} of ${total} ${unit}`} value={completed} max={Math.max(1,total)}/></div>;
}

export default function MalImport({disabled,titlesReady,titles,onStart,onFinish,onEnriched = () => {},onDetailsFinished = () => {}}) {
  const [open,setOpen] = useState(false);
  const [parsed,setParsed] = useState(null);
  const [filename,setFilename] = useState('');
  const [scope,setScope] = useState(DEFAULT_MAL_IMPORT_SCOPE);
  const [error,setError] = useState('');
  const [reading,setReading] = useState(false);
  const [running,setRunning] = useState(false);
  const [stopping,setStopping] = useState(false);
  const [progress,setProgress] = useState(null);
  const [report,setReport] = useState(null);
  const [enriching,setEnriching] = useState(false);
  const [pausing,setPausing] = useState(false);
  const [detailsProgress,setDetailsProgress] = useState(null);
  const [detailsReport,setDetailsReport] = useState(null);
  const [detailsError,setDetailsError] = useState('');
  const [postersOnly,setPostersOnly] = useState(false);
  const [now,setNow] = useState(Date.now);
  const controller = useRef(null), detailsController = useRef(null);
  const generation = useRef(0), active = useRef(true), reportRef = useRef(null);
  const working = running || enriching;
  const plan = useMemo(() => parsed ? planMalImport(parsed,scope) : null,[parsed,scope]);
  const pendingDetails = titles.filter(needsAnimeMetadata).length;
  const missingPosters = titles.filter(needsAnimePoster).length;
  useEffect(() => {
    active.current = true;
    return () => {active.current = false; generation.current++; controller.current?.abort(); detailsController.current?.abort();};
  },[]);
  useEffect(() => {if (report) reportRef.current?.focus();},[report]);
  useEffect(() => {
    if (!enriching) return;
    const timer = setInterval(()=>setNow(Date.now()),1000);
    return () => clearInterval(timer);
  },[enriching]);

  async function chooseFile(e) {
    const file = e.target.files?.[0], current = ++generation.current;
    setParsed(null);setReport(null);setProgress(null);setError('');setFilename(file?.name || '');
    if (!file) return;
    if (file.size > MAX_MAL_FILE_SIZE || !/\.xml$/i.test(file.name)) {setError('Choose an unzipped .xml anime export, up to 10 MB.');return;}
    setReading(true);
    try {const data = parseMalXml(await file.text());if (active.current && current === generation.current) setParsed(data);}
    catch(e) {if (active.current && current === generation.current) setError(e.message);}
    finally {if (active.current && current === generation.current) setReading(false);}
  }
  async function startDetails(items,onlyPosters = false) {
    if (detailsController.current || !items.some(onlyPosters ? needsAnimePoster : needsAnimeMetadata)) return;
    const abort = new AbortController();detailsController.current = abort;
    setPostersOnly(onlyPosters);setNow(Date.now());setEnriching(true);setPausing(false);setDetailsProgress(null);setDetailsError('');setDetailsReport(null);
    try {
      const result = await enrichMalEntries(items,{signal:abort.signal,postersOnly:onlyPosters,onProgress:value=>{if (active.current) setDetailsProgress(value);},onItem:record=>{if (active.current) onEnriched([record]);}});
      if (active.current) setDetailsReport(result);
    } catch(e) {if (active.current) setDetailsError(e.message || 'Background details paused. Your titles are already saved.');}
    finally {detailsController.current = null;if (active.current) {setEnriching(false);onDetailsFinished();}}
  }
  async function runImport() {
    if (disabled || !titlesReady || working || !plan?.entries.length) return;
    const abort = new AbortController();controller.current = abort;
    setRunning(true);setStopping(false);setError('');setReport(null);setProgress({completed:0,total:plan.entries.length,stage:'saving',title:''});
    setDetailsProgress(null);setDetailsReport(null);setDetailsError('');onStart();
    let result;
    try {
      result = await importMalEntries(plan.entries,{existing:titles,signal:abort.signal,onProgress:value=>{if (active.current) setProgress(value);}});
      if (active.current) setReport(result);
    } catch(e) {if (active.current) setError(e.message || 'The import could not start. Please retry.');}
    finally {controller.current = null;if (active.current) setRunning(false);onFinish(result);}
    // No AniList call can start until the foreground save has completed and the
    // admin controls/collection have been released. Its errors stay separate.
    if (active.current && result && !result.cancelled && !result.failed.length && !result.remaining) void startDetails(result.items);
  }
  const skipped = plan ? Object.values(plan.skipped).reduce((sum,n)=>sum+n,0) : 0;
  const complete = report && !report.failed.length && !report.remaining && !report.cancelled;
  const seconds = Math.max(0,Math.ceil(((detailsProgress?.retryAt || 0) - now) / 1000));
  const workerStatus = detailsProgress?.message || 'Preparing the next three-title batch…';
  return <section className="admin-panel mal-import-panel" aria-labelledby="mal-import-heading">
    <div className="mal-import-heading"><div className="mal-import-icon"><ArrowDownToLine size={21} aria-hidden="true"/></div><div><h2 id="mal-import-heading">Bring your anime along.</h2><p>Save your MAL XML titles first. Posters and details fill in afterwards.</p></div><button type="button" className="admin-primary" aria-expanded={open} aria-controls="mal-import-content" disabled={disabled || working} onClick={()=>setOpen(value=>!value)}>{open ? 'Hide import' : 'Sync from MAL'} <FileUp size={15}/></button></div>
    <div className="mal-poster-retry" aria-labelledby="poster-retry-heading">
      <div><h3 id="poster-retry-heading">Recover anime artwork</h3><p id="poster-retry-help">{titlesReady ? `${missingPosters} anime still need a poster.` : 'Loading saved anime…'} No XML upload needed. Uses AniList by MAL ID or title, including previously failed or “ready” entries without artwork.</p></div>
      <button type="button" className="admin-primary" aria-describedby="poster-retry-help" disabled={disabled || working || !titlesReady || !missingPosters} onClick={()=>void startDetails(titles,true)}><RotateCw size={15} aria-hidden="true"/> Retry missing posters ({missingPosters})</button>
    </div>
    {open && <div id="mal-import-content" className="mal-import-content">
      <p className="mal-import-intro">Titles, scores and watch statuses are saved directly from XML in fast database batches. AniList never holds up the title import.</p>
      <ol className="mal-import-steps"><li><a href="https://myanimelist.net/panel.php?go=export" target="_blank" rel="noreferrer">Export your anime list from MAL ↗</a></li><li>Unzip/decompress the download, then choose its <strong>.xml</strong> file below.</li><li>Import your titles. Keep this admin tab open while background artwork loads, or resume missing details later.</li></ol>
      <div className="field-row"><label className="field-label">MAL anime XML export<input type="file" accept=".xml,application/xml,text/xml" disabled={disabled || working || reading} onChange={chooseFile} aria-describedby="mal-file-help"/></label><label className="field-label">Which watched anime?<select value={scope} disabled={disabled || working} onChange={e=>{setScope(e.target.value);setReport(null);setProgress(null);}}><option value="started">All watched: completed, watching, on hold & dropped</option><option value="completed">Completed only</option></select></label></div>
      <p className="mal-import-help" id="mal-file-help">Maximum 10 MB. XML is read locally; account details, comments, tags and dates are not uploaded. AniList needs no login or API key.</p>
      {reading && <p role="status" className="lookup-status"><LoaderCircle size={14} className="spin"/> Reading export…</p>}
      {plan && <div className="mal-import-review">
        <h3>{plan.entries.length} anime ready to import{parsed.username ? ` from ${parsed.username}` : ''}</h3><p className="mal-import-help">{filename} · {parsed.total} export entries. Imported titles are public under <strong>Anime</strong> as soon as they are saved, even without a poster.</p>
        <div className="mal-category-counts">{Object.entries(plan.groups).map(([group,count])=><span key={group}><strong>{count}</strong> {group}</span>)}</div>
        <p className="mal-score-map">Scored anime: 9–10 → Favorite · 7–8 → Liked · 5–6 → Decent · 1–4 → Disliked</p>
        <p className="mal-import-help">{plan.unscored} unscored anime included. For a score of 0 or no score: Completed → Liked · Watching → Liked · On Hold → Decent · Dropped → Disliked. The personal score stays blank.</p>
        <p className="mal-import-help">{skipped} skipped: {plan.skipped.status} outside the selected watch statuses (including plan-to-watch), {plan.skipped.invalid} invalid, {plan.skipped.duplicates} duplicate IDs. Entries are never skipped just because they are unscored.</p>
        <p className="mal-import-help">Matching MAL IDs are updated, never duplicated. Existing artwork and notes are kept. Background work updates metadata only, never your scores, status or My Take. Nothing is deleted.</p>
        {!titlesReady && <p className="mal-import-help" role="status">Wait for published titles to load, or retry the collection below, before importing.</p>}
        {!working && <button type="button" className="admin-primary" disabled={disabled || !titlesReady || !plan.entries.length} onClick={runImport}>Import {plan.entries.length} anime <span>→</span></button>}
      </div>}
      {progress && <div className="mal-import-progress mal-save-progress">
        <ImportProgress label="Step 1 · Titles saved" progress={progress} unit="saved"/>
        {running ? <><p role="status" aria-live="polite"><LoaderCircle size={15} className="spin"/> Saving XML titles, scores and statuses — no AniList requests.</p><button type="button" className="signout" disabled={stopping} onClick={()=>{setStopping(true);controller.current?.abort();}}>{stopping ? 'Stopping after this save batch…' : 'Stop after this save batch'}</button><p className="mal-import-help">An in-flight database batch is allowed to finish and is counted only after confirmation.</p></> : <p className="mal-import-help">Confirmed saved titles remain published, even if background metadata fails or you close the page.</p>}
      </div>}
      {error && <div className="admin-alert error" role="alert">{error}</div>}
      {report && <div className={`admin-alert mal-import-report ${complete ? 'success' : ''}`} ref={reportRef} tabIndex={-1} role="status" aria-live="polite" aria-atomic="true">
        <Check size={18} aria-hidden="true"/><div><strong>{complete ? `Title import complete — ${report.items.length} titles saved.` : report.cancelled ? 'Title import stopped.' : 'Some title saves could not be confirmed.'}</strong><p>{report.added} added · {report.updated} updated · {report.unchanged} unchanged · {report.failed.length} not confirmed · {report.remaining} not attempted.</p>{report.failed.slice(0,3).map(item=><p className="mal-import-failure" key={item.malId}>{item.title}: {item.message}</p>)}{!complete && <p>An interrupted response may still have saved its batch. Re-import the XML safely to check and retry; existing MAL IDs will not be duplicated.</p>}<a href={links.collection('Anime')} target="_blank" rel="noreferrer">View Anime in a new tab ↗</a></div>
      </div>}
    </div>}
    {(pendingDetails > 0 || detailsProgress) && <div className="mal-import-progress mal-details-progress">
      {detailsProgress ? <ImportProgress label={postersOnly ? 'Missing poster recovery' : 'Step 2 · Background posters & details'} progress={detailsProgress} unit="checked"/> : <h3>Posters &amp; details can resume</h3>}
      {enriching ? <>
        <p role="status" aria-live="polite"><LoaderCircle size={15} className="spin"/>{workerStatus}{seconds > 0 && ` Retrying/continuing in ${seconds}s.`}{detailsProgress?.title && ` — ${detailsProgress.title}`}</p>
        <p className="mal-import-help">Batch {detailsProgress?.batch || 1} / {detailsProgress?.batches || 1} · <strong>{detailsProgress?.posters || 0} posters saved</strong> · {detailsProgress?.failed || 0} failed. Each fetched result is saved immediately.</p>
        <button type="button" className="signout" disabled={pausing} onClick={()=>{setPausing(true);detailsController.current?.abort();}}>{pausing ? 'Pausing — confirming in-flight metadata writes…' : 'Pause background details'}</button>
      </> : pendingDetails > 0 && <button type="button" className="signout" disabled={disabled || running || !titlesReady} onClick={()=>void startDetails(titles)}>Resume missing details ({pendingDetails})</button>}
      {detailsProgress?.lastFailure && enriching && <p className="mal-live-error" role="alert">{detailsProgress.lastFailure.title}: {detailsProgress.lastFailure.message} Successfully saved posters are kept; other titles continue unless Supabase cannot save.</p>}
      <p className="mal-import-help">Three-title batches. Every AniList request, including retries, is spaced at least 2 seconds apart. Rate limits use backoff/Retry-After; individual AniList failures do not stop the list. Posters are saved to Supabase one at a time as they arrive, not at the end of a batch.</p>
      <p className="mal-import-help">Keep this admin tab open. Closing/signing out pauses browser work, not saved progress. Use <strong>Retry missing posters</strong> again to restart safely; titles with a saved poster are skipped.</p>
    </div>}
    {detailsError && <div className="admin-alert error" role="alert">{detailsError} Your titles and saved posters are kept. Use Retry missing posters to restart.</div>}
    {detailsReport && <div className="admin-alert mal-details-report" role="status">
      <strong>{detailsReport.cancelled || detailsReport.paused ? 'Background details paused.' : detailsReport.failed.length ? 'Background recovery finished with some errors.' : 'Background details complete.'}</strong>
      <p>{detailsReport.posters} posters saved · {detailsReport.updated} metadata updates saved · {detailsReport.failed.length} failed · {detailsReport.withoutPoster.length} with no poster on AniList · {detailsReport.remaining} not attempted. Title data is unaffected.</p>
      {detailsReport.pauseReason && <p className="mal-live-error">{detailsReport.pauseReason}</p>}
      {detailsReport.failed.slice(0,3).map((item,index)=><p className="mal-import-failure" key={`${item.malId || item.title}:${index}`}>{item.title}: {item.message}</p>)}
      {detailsReport.withoutPoster.length > 0 && <p>AniList did not provide artwork for some titles. They remain eligible for Retry missing posters; they are not marked as recovered.</p>}
    </div>}
  </section>;
}
