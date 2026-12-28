function insuranceRequest(){
 const min=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon'}).format(new Date())
 popup(`<form class="inside" autocomplete="off"><div class="kicker">Travel Frontiers</div><h2 id="modalHeading">${t(askCover)}</h2><p id="feedback" role="alert" hidden></p>
 <fieldset>${field('Modalidade|Cover|Formule','plan',['Normal','Plus'])}
 <label>${t('Viajantes|Travellers|Voyageurs')}<input name="number" type="number" min="1" max="20" value="2" required></label>
 <label class="full">${t('Destino|Destination|Destination')}<input name="place" placeholder="${t(trips[0].name)}" maxlength="80" required pattern=".*\\S.*"></label>
 <label>${t('Ida|Departure|Aller')}<input type="date" min="${min}" name="start" required></label><label>${t('Regresso|Return|Retour')}<input type="date" min="${min}" name="end" required></label>
 <label class="full">${t('Nome completo|Full name|Nom complet')}<input name="full_name" autocomplete="name" minlength="2" maxlength="160" required></label>
 <label class="full">${t('Email|Email|E-mail')}<input name="email" type="email" required></label></fieldset>
 <label class="checkbox"><input type="checkbox" name="privacy" required><span>${t('Li e aceito a|I have read and accept the|J’ai lu et j’accepte la')} <a href="/privacy.html?lang=${langs[lang]}" ${external}>${t('política de privacidade|privacy policy|politique de confidentialité')}</a>.</span></label>
 <div class="formbar"><button type="submit" class="btn">${t(askCover)}</button></div></form>`)
 const form=panel.querySelector('form'),e=form.elements
 e.start.onchange=()=>{
   if(!e.start.value)return
   const date=new Date(e.start.value+'T00:00:00Z')
   date.setUTCDate(date.getUTCDate()+1)
   e.end.min=date.toISOString().slice(0,10)
   if(e.end.value<e.end.min)e.end.value=''
 }
 form.onsubmit=evt=>{
   evt.preventDefault()
   if(!e.place.value.trim()||e.full_name.value.trim().length<2)return failure(t('Confirma o nome e o destino.|Check the name and destination.|Vérifie le nom et la destination.'))
   const cover=e.plan.selectedOptions[0].textContent
   sendRequest(form,{full_name:e.full_name.value.trim(),email:e.email.value.trim(),destination:e.place.value.trim(),
     travel_style:'Seguro '+cover,departure_date:e.start.value,return_date:e.end.value,adults:Number(e.number.value),
     children_ages:[],children_count:0,budget:'undecided',date_flexible:false,consent_privacy:e.privacy.checked,
     notes:'Apenas seguro · '+cover+' · '+e.number.value+' viajantes (idades a confirmar).'})
 }
}
