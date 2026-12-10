import {useEffect,useState} from 'react'
import {supabase} from './supabase'

// Vocabulaire unique des niveaux de positionnement, personnalisable par classe (Réglages → Libellés).
export const DEFAULT_LEVEL_LABELS={N:'Novice',D:'Débrouillé',A:'Averti',E:'Expert',NE:'Non évaluable'}
export const LEVEL_CODES=['N','D','A','E']

export function mergeLevelLabels(custom){
 const out={...DEFAULT_LEVEL_LABELS}
 if(custom&&typeof custom==='object')for(const k of Object.keys(out)){const v=String(custom[k]??'').trim();if(v)out[k]=v}
 return out
}

const cache=new Map()
const listeners=new Set()
export function publishLevelLabels(classId,custom){const labels=mergeLevelLabels(custom);cache.set(classId,labels);listeners.forEach(fn=>fn(classId,labels))}

export function useLevelLabels(classId){
 const [labels,setLabels]=useState(()=>cache.get(classId)||DEFAULT_LEVEL_LABELS)
 useEffect(()=>{
  if(!classId)return
  let active=true
  const onChange=(id,l)=>{if(id===classId&&active)setLabels(l)}
  listeners.add(onChange)
  if(cache.has(classId))setLabels(cache.get(classId))
  else supabase.from('pp_class_settings').select('display_level_labels').eq('class_id',classId).maybeSingle().then(({data})=>{if(!active)return;const l=mergeLevelLabels(data?.display_level_labels);cache.set(classId,l);setLabels(l)})
  return()=>{active=false;listeners.delete(onChange)}
 },[classId])
 return labels
}
export const levelLegend=labels=>LEVEL_CODES.map(c=>`${c} · ${labels[c]}`).join(', ')+`, NE · ${labels.NE}`
