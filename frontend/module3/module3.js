function renderEquipmentCatalog(){
 const q=($('equipmentSearch')?.value||'').toLowerCase();
 const list=data.equipment.filter(x=>(x.name+' '+x.category+' '+x.specifications).toLowerCase().includes(q));
 const equipmentImages={'Arduino Uno Kit':'assets/equipment/arduino.jpg','Digital Multimeter':'assets/equipment/multimeter.jpg','Raspberry Pi 4 Kit':'assets/equipment/raspberry.jpg'};
 if($('equipmentCatalog'))$('equipmentCatalog').innerHTML=list.map(x=>`<div class="equipment-card"><img class="equipment-image" src="${equipmentImages[x.name]||'assets/equipment/arduino.jpg'}" alt="${x.name}" onerror="this.style.display='none'"><div class="equipment-card-body"><strong>${x.name}</strong><small>${x.category} · ${x.specifications}</small><div class="availability"><span>${x.available_quantity}/${x.total_quantity} available</span><span class="badge ${x.available_quantity?'green':'red'}">${x.available_quantity?'Available':'Unavailable'}</span></div></div></div>`).join('')||'<div class="empty">No matching equipment.</div>';
 const active=data.borrowings.filter(x=>['Borrowed','Pending','Approved'].includes(x.status)).length;
 const overdue=data.borrowings.filter(x=>x.status==='Overdue').length;
 const damaged=data.borrowings.filter(x=>['Minor Damage','Severe Damage','Missing'].includes(x.condition)).length;
 if($('borrowMetricAvailable'))$('borrowMetricAvailable').textContent=data.equipment.reduce((n,x)=>n+x.available_quantity,0);
 if($('borrowMetricActive'))$('borrowMetricActive').textContent=active;
 if($('borrowMetricOverdue'))$('borrowMetricOverdue').textContent=overdue;
 if($('borrowMetricDamaged'))$('borrowMetricDamaged').textContent=damaged;
}
function openQR(reference,kind){$('qrModal').classList.add('open');$('qrReference').value=reference;$('qrTitle').textContent=kind==='booking'?'Booking QR check-in / check-out':'Borrowing QR checkout / return';$('qrAction').innerHTML=kind==='booking'?'<option value="checkin">Check-in</option><option value="checkout">Check-out</option>':'<option value="checkout">Check-out</option><option value="return">Return equipment</option>';$('qrImage').src='https://api.qrserver.com/v1/create-qr-code/?size=180x180&data='+encodeURIComponent(reference);$('qrStatus').textContent='Reference ready. Scan physical QR or verify this reference.'}
