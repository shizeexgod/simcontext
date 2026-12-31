import { AdapterError } from '../contracts/index.js';
import type { Input, Output, ProjectManifest } from '../contracts/index.js';
import type { HandoffReport } from './reviewed.js';
import { scoreKeyword, tokenizeContextText } from '../context/ranking.js';
import { countTokens } from '../context/tokens.js';

type Request=NonNullable<Input<'get_agent_briefing'>['handoff']>;
type Projection=NonNullable<Output<'get_agent_briefing'>['data']['handoff']>;
type Note=Projection['notes'][number];

/** Select only from the already validated fresh projection. No path inputs, file reads or re-checks. */
export function projectFreshHandoff(manifest:ProjectManifest,report:HandoffReport|undefined,request:Request,query?:string):Projection {
  const explicit=new Set(request.resourceIds??[]);
  const known=new Set(manifest.resources.map(r=>r.id));
  if([...explicit].some(id=>!known.has(id))) throw new AdapterError('invalid_input','Use known resource IDs.');
  const terms=new Set(unique(tokenizeContextText(query??'')).slice(0,64));
  const matchedResources=new Set(manifest.resources.filter(r=>
    scoreKeyword(`${r.id} ${r.description} ${r.kind}`,terms)>0).map(r=>r.id));
  // Included documentation can help identify a matching asset; unknown doc IDs are not resource edges.
  for(const d of manifest.documentation) if(known.has(d.id)&&scoreKeyword(`${d.title} ${d.excerpt}`,terms)>0) matchedResources.add(d.id);
  const counts={fresh:0,stale:0,missing:0,unverified:0};
  for(const row of report?.notes??[]) counts[row.status]++;
  const scopeById=new Map((report?.notes??[]).filter(r=>r.status==='fresh').map(r=>[r.id,new Set(r.coveredResourceIds)]));
  const candidates=(report?.freshNotes??[]).flatMap(note=>{
    const scope=scopeById.get(note.id);
    if(!scope) return [];
    const roots=new Set(note.resourceIds);
    const domain=explicit.size?explicit:matchedResources;
    const overlap=[...domain].filter(id=>scope.has(id)).length;
    const rootOverlap=[...domain].filter(id=>roots.has(id)).length;
    const lexical=scoreKeyword(`${note.title} ${note.summary}`,terms);
    if(explicit.size && !overlap) return [];
    if(!explicit.size && query!==undefined && !overlap && !lexical) return [];
    return [{note,rootOverlap,overlap,lexical}];
  }).sort((a,b)=>b.rootOverlap-a.rootOverlap||b.overlap-a.overlap||b.lexical-a.lexical||(a.note.id<b.note.id?-1:a.note.id>b.note.id?1:0));

  const notes:Note[]=[];
  // Whole notes only: projection accounting includes JSON escaping and array punctuation,
  // not the enclosing tool result, host tokens or model costs.
  for(const candidate of candidates){
    if(notes.length>=request.maxNotes) break;
    const payload=JSON.stringify([...notes,candidate.note]);
    if(Buffer.byteLength(payload,'utf8')<=request.maxBytes && countTokens(payload)<=request.maxTokens)
      notes.push(candidate.note);
  }
  const payload=JSON.stringify(notes);
  return {
    status:report?'loaded':'not-loaded',evidence:report?.evidence??'reviewed-snapshot-metadata-only',
    ...(report?.sourceEvidence?{sourceEvidence:report.sourceEvidence}:{}),
    basedOnSnapshot:report?.basedOn??null,revisionStatus:report?.revision.status??'not-loaded',revisionVerified:false,notesAreUntrusted:true,
    counts,matchedNotes:candidates.length,notes,
    projectedBytes:Buffer.byteLength(payload,'utf8'),exactTokens:countTokens(payload),tokenMethod:'cl100k_base',
  };
}

function unique(values:string[]):string[]{return [...new Set(values)];}
