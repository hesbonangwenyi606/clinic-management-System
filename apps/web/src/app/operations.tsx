'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { hasAnyRole, type RoleSet, canAccessModule, canPerform, CLINICIAN_ROLES } from '@cms/access';
import Reports from './reports';
import Employees from './employees';
import { LoadingState } from '../components/motion';
import { api } from '../lib/api';
import RecordPicker from '../components/record-picker';
import { formatTriageVital, triageVitals } from './triage-vitals';
import Inpatient from './inpatient';
type Person = { id:string; patientNumber:string; firstName:string; lastName:string };
type Visit = { id:string; visitNumber:string; status:string; patient:Omit<Person,'id'> };
type Row = { id:string; department?:string; summary?:string; details?:Record<string,string|number>; createdAt?:string;category?:string;reference?:string;incurredAt?:string; visit?:Visit; patient?:Person; testName?:string; status?:string; result?:string; name?:string; batch?:string; quantity?:number; reorderLevel?:number; expiresAt?:string; instructions?:string; stockItem?:{name:string}; dispensedAt?:string; description?:string; amountCents?:number; mpesaAttempt?:{status:string;message?:string|null}|null; payments?:{id:string;amountCents:number;method:string;reference:string;reversal?:{reason:string}|null}[]; amendments?:{id:string;text:string;reason:string;createdAt:string}[]; scheduledAt?:string; reason?:string; email?:string; firstName?:string; lastName?:string; role?:string; active?:boolean; action?:string; entityId?:string; user?:{firstName:string;lastName:string} };
type Field = { name:string; label:string; type?:string; options?:string[]; optional?:boolean; min?:number; max?:number; step?:string };
type Module = { key:string; label:string; area:string; fields:Field[] };
const careFields:Field[] = [{name:'summary',label:'Assessment / care note',type:'textarea'}];
const modules:Module[] = [
 {key:'inpatient',label:'Inpatient care',area:'inpatient',fields:[]},
 {key:'triage',label:'Triage',area:'care',fields:[{...careFields[0],label:'Triage notes'}, ...Object.entries(triageVitals).map(([name,vital]) => ({
   ...vital, name, label: `${vital.label} (${vital.unit})`, type:'number', optional:true,
 }))]},
 {key:'clinical',label:'Clinical records',area:'care',fields:[...careFields,{name:'diagnosis',label:'Diagnosis'},{name:'plan',label:'Treatment plan',type:'textarea'}]},
 {key:'labs',label:'Laboratory',area:'labs',fields:[{name:'testName',label:'Requested test'}]},
 {key:'stock',label:'Pharmacy stock',area:'stock',fields:[{name:'name',label:'Medicine / strength'},{name:'batch',label:'Batch number'},{name:'expiresAt',label:'Expiry date',type:'date'},{name:'quantity',label:'Opening quantity',type:'number',min:0},{name:'reorderLevel',label:'Reorder level',type:'number',min:0}]},
 {key:'movements',label:'Stock usage history',area:'movements',fields:[]},
 {key:'prescriptions',label:'Prescriptions',area:'prescriptions',fields:[{name:'stockItemId',label:'Medicine batch',type:'stock'},{name:'quantity',label:'Quantity',type:'number',min:1},{name:'instructions',label:'Dose, frequency and duration',type:'textarea'}]},
 {key:'invoices',label:'Billing & payments',area:'invoices',fields:[{name:'description',label:'Charge description'},{name:'amount',label:'Amount (KES)',type:'number',min:0.01,step:'0.01'}]},
 {key:'recovery',label:'Nursing Kardex',area:'care',fields:[...careFields,{name:'observation',label:'Observation / nursing care',type:'textarea'}]},
 {key:'catering',label:'Catering',area:'care',fields:[...careFields,{name:'diet',label:'Diet / meal order'},{name:'restrictions',label:'Dietary restrictions',optional:true}]},
 {key:'appointments',label:'Appointments',area:'appointments',fields:[{name:'scheduledAt',label:'Appointment time',type:'datetime-local'},{name:'reason',label:'Reason'}]},
 {key:'expenses',label:'Expenses',area:'expenses',fields:[{name:'description',label:'Expense description'},{name:'category',label:'Category',options:['SUPPLIES','SALARIES','UTILITIES','RENT','MAINTENANCE','OTHER']},{name:'amount',label:'Amount (KES)',type:'number',min:0.01,step:'0.01'},{name:'reference',label:'Unique expense reference'},{name:'incurredAt',label:'Incurred date',type:'date'}]},
 {key:'staff',label:'Employees & accounts',area:'staff',fields:[]},
 {key:'reports',label:'Reports',area:'reports',fields:[]},
 {key:'audit',label:'Audit log',area:'audit',fields:[]},
];
const currency = (cents:number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(cents/100);
const date = (value?:string) => value ? new Date(value).toLocaleString('en-KE') : '';
export default function Operations({role,patients,visits,userId,embeddedArea,onPatientDesk,initialModule,externalMenu}:{role:RoleSet;patients:Person[];visits:Visit[];userId:string;embeddedArea?:'prescriptions';onPatientDesk?:()=>void;initialModule?:string;externalMenu?:boolean}) {
 const available = modules.filter(m => embeddedArea ? m.key === embeddedArea && canPerform(role,'prescriptions.read') : canAccessModule(role,m.key));
 const [key,setKey] = useState(available.some(m=>m.key===initialModule) ? initialModule! : available[0]?.key ?? '');
 const [menuOpen,setMenuOpen] = useState(true);
 const mod = available.find(m => m.key === key) ?? available[0];
 const [rows,setRows] = useState<Row[]>([]);
 const [stock,setStock] = useState<Row[]>([]);
 const [page,setPage] = useState(1),[search,setSearch]=useState(''),[status,setStatus]=useState('');
 const request=useRef(0);
 const [error,setError] = useState(''); const [notice,setNotice] = useState(''); const [busy,setBusy] = useState(false); const [loading,setLoading] = useState(false);
 const load = useCallback(async () => {
   const id=++request.current;
   if (!mod) return;
   if (['reports','staff','inpatient'].includes(mod.area)) { setLoading(false); return; }
   setLoading(true); setError('');
   try {
     const query=new URLSearchParams({page:String(page),pageSize:'50',search,status,...(mod.area==='care'?{department:mod.key.toUpperCase()}:{})});
     const result=await api<Row[]>(`/operations/${mod.area}?${query}`);
     if(id===request.current)setRows(result);
   } catch (e) { if(id===request.current)setError(e instanceof Error ? e.message : 'Unable to load module.'); }
   finally { if(id===request.current)setLoading(false); }
 },[mod,page,search,status]);
 useEffect(() => { setRows([]); setNotice(''); const timeout=window.setTimeout(()=>void load(),search ? 250 : 0);return ()=>{window.clearTimeout(timeout);request.current++;}; },[load,search]);
 async function submit(event:FormEvent<HTMLFormElement>, path:string, transform?:(data:Record<string,unknown>)=>Record<string,unknown>) {
   event.preventDefault(); const form=event.currentTarget;
   const data:Record<string,unknown> = {};
   new FormData(form).forEach((v,k) => { if (v !== '') data[k]=v; });
   setBusy(true);setError('');setNotice('');
   try { await api(path.startsWith('/')?path:`/operations/${path}`,{method:'POST',body:JSON.stringify(transform ? transform(data) : data)}); form.reset(); await load();setNotice('Saved successfully.'); }
   catch(e) {setError(e instanceof Error ? e.message : 'Unable to save.');} finally {setBusy(false);}
 }
 function create(data:Record<string,unknown>) {
   for (const field of mod.fields) if (field.type === 'number' && data[field.name] !== undefined) data[field.name]=Number(data[field.name]);
   if (mod.area === 'care') { const {visitId,summary,...details}=data;return {visitId,summary,department:mod.key.toUpperCase(),details}; }
   if (data.amount !== undefined) {data.amountCents=Math.round(Number(data.amount)*100);delete data.amount;}
   if (data.expiresAt) data.expiresAt=new Date(String(data.expiresAt)).toISOString();
   if (data.incurredAt) data.incurredAt=new Date(String(data.incurredAt)+'T00:00:00').toISOString();
   if (data.scheduledAt) data.scheduledAt=new Date(String(data.scheduledAt)).toISOString();
   return data;
 }
 if (!mod) return <p>No additional modules are assigned to your role.</p>;
 const needsVisit = ['care','labs','prescriptions','invoices'].includes(mod.area);
 const visible = mod.area === 'care' ? rows.filter(r => r.department === mod.key.toUpperCase()) : rows;
 return <section className={`operations${embeddedArea || externalMenu ? ' operations-embedded' : ` operations-layout${menuOpen ? '' : ' menu-closed'}`}`}>{!embeddedArea && !externalMenu && <><button type="button" className="department-menu-toggle" aria-label={menuOpen ? 'Hide departments menu' : 'Show departments menu'} aria-expanded={menuOpen} aria-controls="department-menu" onClick={()=>setMenuOpen(open=>!open)}><span aria-hidden="true"><i></i><i></i><i></i></span><span>Departments</span></button>{menuOpen && <nav id="department-menu" className="module-tabs department-nav" aria-label="Clinic departments"><div className="department-nav-heading"><span className="department-nav-mark" aria-hidden="true">+</span><div><strong>Departments</strong><small>Clinic workspace</small></div></div><span className="department-nav-label">WORK AREAS</span>{onPatientDesk && <button type="button" onClick={onPatientDesk}><span className="department-nav-dot" aria-hidden="true" />Patient desk</button>}{available.map(m => <button type="button" className={mod.key===m.key?'selected':''} aria-current={mod.key===m.key?'page':undefined} key={m.key} onClick={()=>{request.current++;setRows([]);setKey(m.key);setPage(1);setSearch('');setStatus('');}}><span className="department-nav-dot" aria-hidden="true" />{m.key === 'clinical' ? 'Plan Of action' : m.label}</button>)}</nav>}</>}
 <div className="motion-page" key={mod.key}>{mod.area!=='staff' && mod.area!=='inpatient' && <div className="panel-heading"><div className="department-title">{!externalMenu && mod.key !== 'clinical' && <h2>{mod.label}</h2>}{busy && <span className="save-feedback" role="status"><span className="motion-spinner" aria-hidden="true" />Saving changes…</span>}</div>{mod.area !== 'reports' && <button className="quiet-button" disabled={busy || loading} aria-busy={loading} onClick={()=>void load()}>Refresh</button>}</div>}
 {error && <p className="alert error" role="alert">{error}</p>}{notice && <p className="alert success" role="status">{notice}</p>}
 {!['staff','reports','inpatient'].includes(mod.area) && <div className="panel form-grid"><label>Search records<input value={search} onChange={e=>{request.current++;setSearch(e.target.value);setPage(1);}} placeholder="Patient name, number or record reference"/></label>{['labs','prescriptions','appointments'].includes(mod.area)&&<label>Status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">All statuses</option>{(mod.area==='labs'?['REQUESTED','RESULTED']:mod.area==='prescriptions'?['PENDING','DISPENSED']:['BOOKED','ATTENDED','CANCELLED']).map(s=><option key={s}>{s}</option>)}</select></label>}</div>}
 {mod.fields.length > 0 && canPerform(role,mod.area === 'care' ? 'care.'+mod.key : mod.area+'.create') && <form key={mod.key} className="panel form-grid module-form" onSubmit={e=>void submit(e,mod.area,create)}>
 {needsVisit && <RecordPicker kind="visits" name="visitId" label="Visit"/>}
 {mod.area==='appointments' && <RecordPicker kind="patients" name="patientId" label="Patient"/>}
 {mod.fields.map(f=>f.type==='stock'?<RecordPicker key={f.name} kind="stock" name={f.name} label={f.label}/>:<label key={f.name}>{f.label}{f.options ? <select name={f.name}>{f.options.filter(o=>f.name!=='role' || hasAnyRole(role,['SUPER_ADMIN']) || o!=='CLINIC_ADMIN').map(o=><option key={o}>{o}</option>)}</select> : f.type==='patient' ? <select name={f.name} defaultValue=""><option value="">No patient link (staff account)</option>{patients.map(p=><option key={p.id} value={p.id}>{p.patientNumber} — {p.firstName} {p.lastName}</option>)}</select> : f.type==='stock' ? <select name={f.name} required defaultValue=""><option value="" disabled>Select medicine batch</option>{stock.map(s=><option key={s.id} value={s.id}>{s.name} · {s.batch} · {s.quantity} in stock</option>)}</select> : f.type==='textarea' ? <textarea name={f.name} required={!f.optional} maxLength={4000}/> : <input name={f.name} type={f.type??'text'} required={!f.optional} min={f.min} max={f.max} step={f.step??(f.type==='number'?'1':undefined)} minLength={f.type==='password'?6:undefined} pattern={f.type==='password'?'(?=.*[A-Z])(?=.*[a-z]).{6,}':undefined} title={f.type==='password'?'Use at least six characters, including an uppercase and a lowercase letter.':undefined} maxLength={f.type==='password'?72:500}/> }</label>)}
 <button className="wide-button" disabled={busy}>Save {mod.label.toLowerCase()}</button></form>}
 {mod.area==='invoices' && <p className="subtle">M-Pesa and bank payments are manually recorded receipts. No payment is initiated or verified with a provider.</p>}
 {!['triage','reports','staff','inpatient'].includes(mod.key) && !loading && !error && <section className="panel triage-activity"><div className="triage-activity-header"><div><p className="eyebrow">DEPARTMENT RECORDS</p><h3>{mod.label} activity</h3><p>Records for this section. Open a record for details and available actions.</p></div><span>{visible.length} on this page</span></div><div className="table-wrap"><table><thead><tr><th>Date &amp; time</th><th>{['stock','movements'].includes(mod.area) ? 'Item' : mod.area==='expenses' ? 'Reference' : mod.area==='audit' ? 'Action' : 'Patient / record'}</th><th>Details</th><th>Status / value</th><th>Action</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td>{date(row.scheduledAt ?? row.incurredAt ?? row.createdAt) || '-'}</td><td><strong>{row.visit ? `${row.visit.patient.firstName} ${row.visit.patient.lastName}` : row.patient ? `${row.patient.firstName} ${row.patient.lastName}` : row.stockItem?.name ?? row.name ?? row.reference ?? row.action ?? '-'}</strong><small>{row.visit?.visitNumber ?? row.patient?.patientNumber}</small></td><td className="triage-summary">{row.summary ?? row.testName ?? row.description ?? row.instructions ?? row.reason ?? (row.batch ? `Batch ${row.batch}` : row.entityId) ?? '-'}</td><td>{row.status?.replaceAll('_',' ') ?? (row.amountCents !== undefined ? currency(row.amountCents) : row.quantity !== undefined ? `${row.quantity} units` : row.dispensedAt ? 'Dispensed' : '-')}</td><td className="triage-summary"><a href={`#record-${row.id}`}>View details</a></td></tr>)}{visible.length===0 && <tr><td colSpan={5} className="empty">No matching records.</td></tr>}</tbody></table></div></section>}
 {mod.key==='triage' && !loading && <section className="panel triage-activity"><div className="triage-activity-header"><div><h3>Triage activity</h3></div><span>{visible.length} on this page</span></div><div className="table-wrap"><table><thead><tr><th>Date &amp; time</th><th>Patient</th><th>Visit</th><th>Assessment</th><th>Vitals</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td>{date(row.createdAt) || '-'}</td><td><strong>{row.visit ? `${row.visit.patient.firstName} ${row.visit.patient.lastName}` : '-'}</strong><small>{row.visit?.patient.patientNumber}</small></td><td>{row.visit?.visitNumber ?? '-'}</td><td className="triage-summary">{row.summary || '-'}<br/><a href={`#record-${row.id}`}>View details</a></td><td><div className="triage-vitals">{Object.entries(row.details??{}).length ? Object.entries(row.details??{}).map(([key,value])=><span key={key}>{formatTriageVital(key,value)}</span>) : '-'}</div></td></tr>)}{visible.length===0 && <tr><td colSpan={5} className="empty">No triage activity found.</td></tr>}</tbody></table></div></section>}
 {mod.area==='inpatient' ? <Inpatient role={role} showTitle={!externalMenu}/> : mod.area==='staff' ? <Employees role={role} userId={userId} patients={patients} showTitle={!externalMenu} /> : mod.area==='reports' ? <Reports showTitle={!externalMenu} /> : loading ? <LoadingState label={`Loading ${mod.label.toLowerCase()}…`} /> : <div className="record-list">{visible.map(row=><article className="panel record" id={`record-${row.id}`} key={row.id}>
 <div><strong>{row.visit ? `${row.visit.patient.firstName} ${row.visit.patient.lastName} · ${row.visit.visitNumber}` : row.patient ? `${row.patient.firstName} ${row.patient.lastName}` : row.name ?? row.email ?? row.action}</strong><small>{date(row.createdAt ?? row.scheduledAt)}</small></div>
 {row.summary && <><p>{row.summary}</p>{Object.entries(row.details??{}).map(([k,v])=><p key={k}>{mod.key==='triage' ? formatTriageVital(k,v) : <><b>{k}: </b>{String(v)}</>}</p>)}</>}
 {row.amendments?.map(a=><p key={a.id}><b>Amendment:</b> {a.text}<br/><small>{a.reason} - {date(a.createdAt)}</small></p>)}
 {((mod.area==='labs' && row.status==='RESULTED' && canPerform(role,'labs.result')) || (mod.area==='care' && canPerform(role,'care.'+mod.key))) && <details><summary>Add amendment</summary><form className="form-stack" onSubmit={e=>void submit(e,`/workflows/${mod.area}/${row.id}/amendments`)}><label>Correction / addendum<textarea name="text" required maxLength={10000}/></label><label>Reason<input name="reason" required minLength={5} maxLength={2000}/></label><button disabled={busy}>Save amendment</button></form></details>}
 {row.testName && <p>{row.testName} · {row.status}{row.result && <><br/>{row.result}</>}</p>}
 {mod.area==='labs' && row.status==='REQUESTED' && canPerform(role,'labs.result') && <form className="inline-form" onSubmit={e=>void submit(e,`labs/${row.id}/result`)}><label>Final result<textarea name="result" required maxLength={10000}/></label><button disabled={busy} className="quiet-button">Save final result</button></form>}
 {mod.area==='stock' && <><p>Batch {row.batch} · {row.quantity} units · reorder at {row.reorderLevel} · expires {date(row.expiresAt)}</p>{(Number(row.quantity)<=Number(row.reorderLevel) || new Date(row.expiresAt!)<=new Date()) && <p className="alert error">Low stock or expired batch</p>}{canPerform(role,'stock.adjust') && <form className="inline-form" onSubmit={e=>void submit(e,`stock/${row.id}/movements`,d=>({...d,quantity:Number(d.quantity)}))}><label>Adjustment (+ received / − removed)<input name="quantity" type="number" step="1" required/></label><label>Reason<input name="reason" required maxLength={500}/></label><button className="quiet-button" disabled={busy}>Adjust stock</button></form>}</>}
 {mod.area==='movements' && <p>{row.stockItem?.name} · {row.quantity} units · {row.reason}</p>}
 {mod.area==='prescriptions' && <><p>{row.stockItem?.name} · {row.quantity} units</p><p>{row.instructions}</p>{row.dispensedAt ? <p>Dispensed {date(row.dispensedAt)}</p> : canPerform(role,'prescriptions.dispense') && <form onSubmit={e=>void submit(e,`prescriptions/${row.id}/dispense`)}><button className="quiet-button" disabled={busy}>Dispense prescription</button></form>}</>}
 {mod.area==='expenses' && <p>{row.description} · {currency(row.amountCents??0)} · {row.category}<br/>{date(row.incurredAt)} · {row.reference}</p>}
 {mod.area==='invoices' && <>{row.mpesaAttempt && <p>M-Pesa request: {row.mpesaAttempt.status.replaceAll('_',' ')}{row.mpesaAttempt.message && <> - {row.mpesaAttempt.message}</>}</p>}<p>{row.description} · {currency(row.amountCents??0)}</p><p>Balance: {currency((row.amountCents??0)-(row.payments??[]).filter(p=>!p.reversal).reduce((n,p)=>n+p.amountCents,0))}</p><p>{(row.payments??[]).length} recorded payment(s)</p>{row.payments?.map(p=><div key={p.id}><p>Receipt {p.reference} - {currency(p.amountCents)} - {p.method}{p.reversal && <> - Reversed: {p.reversal.reason}</>}</p>{!p.reversal && hasAnyRole(role,['SUPER_ADMIN','CLINIC_ADMIN','ACCOUNTANT']) && <details><summary>Reverse incorrect receipt</summary><p>This reverses the ledger entry and restores the invoice balance. Confirm any actual money return separately.</p><form className="inline-form" onSubmit={e=>void submit(e,`/workflows/payments/${p.id}/reverse`)}><label>Reason<input name="reason" required minLength={5} maxLength={2000}/></label><button disabled={busy}>Confirm reversal</button></form></details>}</div>)}{!row.mpesaAttempt && canPerform(role,'invoices.payment') && (row.amountCents??0)>(row.payments??[]).filter(p=>!p.reversal).reduce((n,p)=>n+p.amountCents,0) && <form className="inline-form" onSubmit={e=>void submit(e,`invoices/${row.id}/payments`,d=>({amountCents:Math.round(Number(d.amount)*100),method:d.method,reference:d.reference}))}><label>Payment (KES)<input type="number" name="amount" required min="0.01" step="0.01"/></label><label>Method<select name="method"><option value="CASH">Cash</option><option value="MPESA_RECORDED">M-Pesa receipt (record only)</option><option value="BANK_RECORDED">Bank receipt (record only)</option></select></label><label>Unique receipt reference<input name="reference" required maxLength={100}/></label><button className="quiet-button" disabled={busy}>Record payment</button></form>}</>}
 {mod.area==='appointments' && <><p>{date(row.scheduledAt)} · {row.reason} · {row.status}</p>{row.status==='BOOKED' && canPerform(role,'appointments.update') && <div className="inline-form">{['ATTENDED','CANCELLED'].map(status=><form key={status} onSubmit={e=>void submit(e,`appointments/${row.id}/status`)}><input type="hidden" name="status" value={status}/><button className="quiet-button" disabled={busy}>Mark {status.toLowerCase()}</button></form>)}</div>}</>}
 {mod.area==='audit' && <p>{row.user?.firstName} {row.user?.lastName} · {row.entityId}</p>}
 </article>)}{visible.length===0 && mod.key!=='triage' && <p className="empty">No records yet.</p>}<nav className="inline-form" aria-label="Department pages"><button className="quiet-button" disabled={page===1||loading} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page}</span><button className="quiet-button" disabled={rows.length<50||loading} onClick={()=>setPage(p=>p+1)}>Next</button></nav></div>}
 {mod.key === 'clinical' && hasAnyRole(role,CLINICIAN_ROLES) && <Operations role={role} patients={patients} visits={visits} userId={userId} embeddedArea="prescriptions" />}
 </div></section>;
}
