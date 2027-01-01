function chartMotionClass(){return window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches?' no-motion':''}
function renderReturnDonut(good,damage,missing,total,overdue){const circumference=2*Math.PI*46;const goodLen=good/total*circumference,damageLen=damage/total*circumference,missingLen=missing/total*circumference;return `<div class="donut" role="img" aria-label="${good} good, ${damage} damaged, ${missing} missing"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="donut-base" cx="60" cy="60" r="46"></circle><circle class="donut-segment good" cx="60" cy="60" r="46" pathLength="${circumference}" style="--dash:${goodLen} ${circumference-goodLen};--offset:0"></circle><circle class="donut-segment damage" cx="60" cy="60" r="46" pathLength="${circumference}" style="--dash:${damageLen} ${circumference-damageLen};--offset:${-goodLen}"></circle><circle class="donut-segment missing" cx="60" cy="60" r="46" pathLength="${circumference}" style="--dash:${missingLen} ${circumference-missingLen};--offset:${-(goodLen+damageLen)}"></circle></svg><span class="donut-total">${total}</span></div><div class="donut-legend"><div class="legend-row"><i class="legend-dot good"></i>Good <b>${good}</b></div><div class="legend-row"><i class="legend-dot damage"></i>Damage <b>${damage}</b></div><div class="legend-row"><i class="legend-dot missing"></i>Missing <b>${missing}</b></div><div class="legend-row">Overdue <b>${overdue}</b></div></div>`}
function renderOperationalReport(a){
  // The strip states only figures the KPI row and charts do NOT already show.
  // Bookings, busiest slot, spaces open, overdue and returns all have their own
  // home below, so repeating them here produced visual contradictions.
  if($('reportApproval')){
    const d=a.approval_time_days;
    $('reportApproval').textContent=(d==null||isNaN(d))?'—':(Number(d)===0?'Same day':Number(d).toFixed(1));
  }
  if($('reportIdle')){
    const units=(a.equipment_utilization||[]);
    const avail=units.reduce(function(n,e){return n+(Number(e.available_quantity)||0)},0);
    const total=units.reduce(function(n,e){return n+(Number(e.total_quantity)||0)},0);
    $('reportIdle').textContent=total?avail+' / '+total:'—';
  }
}
function exportOperationalAnalytics(){const a=window.lastOperationalAnalytics||{};const rows=[];rows.push(['Metric','Value']);rows.push(['Peak slot',(a.peak_hours||[])[0]?.start_time||'']);rows.push(['Peak bookings',(a.peak_hours||[])[0]?.bookings||0]);rows.push(['Overdue returns',a.overdue||0]);rows.push(['Average approval days',a.approval_time_days||0]);(a.equipment_utilization||[]).forEach(x=>rows.push(['Equipment '+String(x.equipment_name||x.name||''),(x.total_quantity||0)+' total / '+(x.available_quantity||0)+' available']));if(typeof downloadCSV==='function')downloadCSV('myfklab-operational-analytics-'+reportStamp()+'.csv',rows.shift(),rows)}
async function loadAnalytics(range){try{
  const selected=range||$('analyticsRange')?.value||'30';
  const endpoint=selected==='all'?'/api/analytics':'/api/analytics/'+selected;
  const a=await request(endpoint);window.lastOperationalAnalytics=a;renderOperationalReport(a);
  // The range is already stated by the #analyticsRange select right beside this
  // label, so repeating it produced "Last 30 days | Last 30 days". This slot
  // reports recency instead.
  if($('analyticsUpdated')){
    const stamp=new Date();
    $('analyticsUpdated').textContent='Updated '+stamp.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
  }
  renderAnalyticsKpis(a);
  // "12-03" is ambiguous (month-day vs day-month) and outside-range rows made it
  // worse. Label in the reader's own locale.
  const trend=(a.booking_trend||[]).map(function(x){
    const raw=String(x.day||'');
    let label=raw.slice(5);
    const d=new Date(raw+'T00:00:00');
    if(!isNaN(d)) label=d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
    return {label:label, value:Number(x.bookings)||0};
  }).reverse();
  if($('bookingTrend'))$('bookingTrend').innerHTML=window.dv
    ?dv.columns(trend,{empty:{icon:'trend',title:'No bookings in this range',hint:'Reservations appear here as soon as one is created.'}})
    :trend.map(x=>`<div class="bar-item"><span class="bar-value">${x.value}</span><span class="bar-label">${esc(x.label)}</span></div>`).join('');
  if($('venueAnalytics')){
    const venues=a.venues||[];
    $('venueAnalytics').innerHTML=window.dv
      ?(venues.length?dv.bars(venues.map(v=>{
          var free=Number(v.available_spaces)||0,total=Number(v.spaces)||0;
          /* Bar length encodes the FREE RATIO, not the raw count: a 3-space
             venue at 100% free must draw as long as a 4-space one. Using the
             count made the smaller venue look less available, which is false. */
          return {label:v.venue_name||v.name||'Venue',
                  value:total?Math.round(free/total*100):0,
                  max:100,
                  text:free+'/'+total+' open',
                  color:total&&free===total?'#007a3d':(total&&free===0?'#b00020':'#9a6a12')};
        }),{empty:{icon:'venue',title:'No venues configured',hint:'Add a lab venue to see occupancy here.'}}):dv.emptyState({icon:'venue',title:'No venues configured',hint:'Add a lab venue to see occupancy here.'}))
      :'';
  }
  const cond=Object.fromEntries((a.return_conditions||[]).map(x=>[String(x.equipment_condition||x.condition||''),Number(x.total)||0]));
  if($('returnAnalytics')){
    const segs=[{label:'Good',value:cond.Good||0,color:'#007a3d'},{label:'Minor damage',value:cond['Minor Damage']||0,color:'#9a6a12'},{label:'Severe damage',value:cond['Severe Damage']||0,color:'#b00020'},{label:'Missing',value:cond.Missing||0,color:'#8f001a'}].filter(s=>s.value>0);
    $('returnAnalytics').innerHTML=window.dv?dv.donut(segs,{unit:'returns',empty:{icon:'condition',title:'No returns recorded',hint:'Equipment condition appears once a borrowing is returned.'}}):'';
  }
}catch(e){if($('bookingTrend'))$('bookingTrend').innerHTML=window.dv?dv.emptyState({icon:'alert',title:'Analytics unavailable',hint:e.message}):'<div class="chart-empty">Analytics unavailable</div>'}}

/* KPI tiles above the grid — every value read from the same payload the
   charts use, so the strip and the charts can never disagree. */
function renderAnalyticsKpis(a){
  const el=$('analyticsKpis');if(!el)return;if(!window.dv){el.innerHTML='';return}
  const trend=a.booking_trend||[];
  const totalBookings=trend.reduce((s,x)=>s+(Number(x.bookings)||0),0);
  const peak=(a.peak_hours||[])[0];
  const venues=a.venues||[];
  const openSpaces=venues.reduce((s,v)=>s+(Number(v.available_spaces)||0),0);
  const allSpaces=venues.reduce((s,v)=>s+(Number(v.spaces)||0),0);
  const returned=(a.return_conditions||[]).reduce((s,x)=>s+(Number(x.total)||0),0);
  const overdue=Number(a.overdue)||0;
  el.innerHTML=
    dv.kpi({icon:'trend',label:'Bookings in range',value:totalBookings,tone:totalBookings?'':'warn',hint:trend.length+' active day'+(trend.length===1?'':'s')})+
    dv.kpi({icon:'clock',label:'Busiest slot',value:peak?peak.start_time:'—',tone:peak?'':'warn',hint:peak?(peak.bookings+' booking'+(Number(peak.bookings)===1?'':'s')):'No bookings yet'})+
    dv.kpi({icon:'venue',label:'Spaces open now',value:openSpaces+'/'+allSpaces,tone:openSpaces?'good':'warn',hint:venues.length?'across '+venues.length+' venue'+(venues.length===1?'':'s'):'No venues'})+
    dv.kpi({icon:'alert',label:'Overdue returns',value:overdue,tone:overdue?'bad':'good',hint:(returned?returned+' return'+(returned===1?'':'s')+' logged, none late':'No returns in this range')});
}
