// Private V2 preview. Copy and field choices follow trip-request-form.tsx and /[lang]/pedido.
const RequestForm = (() => {
const budgetIds = ["under_500", "500_1000", "1000_1500", "1500_2000", "over_2000", "undecided"];

function nextDate(date) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(year, month - 1, day + 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
}

const copy = {
  pt: {
    fullName: "Nome completo", email: "Email", emailInvalid: "Introduz um endereço de email válido.", dateOrder: "A data de regresso tem de ser posterior à data de partida.", phone: "Telefone", destination: "Destino ou ideia de viagem", destinationHint: "Ex.: Japão, praia com crianças ou estou aberto a sugestões",
    departure: "Data de partida", returning: "Data de regresso", flexible: "Tenho flexibilidade nas datas", dateRule: "Indica as datas de partida e regresso ou, se forem flexíveis, o período aproximado.", travelers: "Quantas pessoas vão viajar? *", adults: "Adultos *", children: "Crianças", selectAge: "Seleciona a idade", adult: "adulto", adultsPlural: "adultos", year: "ano", years: "anos",
    budgetTitle: "Qual é o orçamento aproximado por pessoa? *", budgetHint: "Considera o valor aproximado que tens disponível por pessoa para a viagem.",
    budgets: ["Até 500 €", "500 € – 1.000 €", "1.000 € – 1.500 €", "1.500 € – 2.000 €", "Mais de 2.000 €", "Ainda não defini"],
    style: "Estilo de viagem", styleHint: "Praia, circuito, cidade…", details: "Mais detalhes", detailsHint: "Partilha todas as preferências ou requisitos importantes para a tua viagem",
    privacy: "Li a", privacyLink: "informação de privacidade", privacyEnd: "e autorizo a utilização dos dados para responder a este pedido. *", send: "Enviar pedido", sending: "A enviar…", sent: "Pedido enviado com sucesso! Vou analisar as informações e responder-te por email nas próximas 24 horas.", failed: "Não foi possível enviar o pedido. Tenta novamente mais tarde.", rateLimited: "Recebemos vários pedidos desta ligação. Aguarda uma hora antes de tentar novamente ou contacta-me por email.", invalid: "Revê os campos obrigatórios e tenta novamente.", invalidContact: "Confirma o nome e o formato do email.", invalidDestination: "Indica o destino ou uma ideia de viagem.", invalidTravelers: "Confirma o número de adultos e seleciona a idade de cada criança.", invalidBudget: "Seleciona um orçamento aproximado.", invalidPrivacy: "Assinala a autorização de privacidade.", period: "Período aproximado", periodHint: "Por exemplo, segunda quinzena de abril", invalidDates: "Confirma as datas ou indica um período aproximado.",
  },
  en: {
    fullName: "Full name", email: "Email", emailInvalid: "Enter a valid email address.", dateOrder: "The return date must be after the departure date.", phone: "Phone", destination: "Destination or trip idea", destinationHint: "E.g. Japan, a beach trip with children, or I’m open to suggestions",
    departure: "Departure date", returning: "Return date", flexible: "My dates are flexible", dateRule: "Enter your departure and return dates or, if flexible, an approximate travel period.", travelers: "How many people are travelling? *", adults: "Adults *", children: "Children", selectAge: "Select age", adult: "adult", adultsPlural: "adults", year: "year", years: "years",
    budgetTitle: "What is your approximate budget per person? *", budgetHint: "Consider the approximate amount you have available per person for this trip.",
    budgets: ["Up to €500", "€500 – €1,000", "€1,000 – €1,500", "€1,500 – €2,000", "Over €2,000", "I haven’t decided yet"],
    style: "Travel style", styleHint: "Beach, touring, city break…", details: "More details", detailsHint: "Share any preferences or important requirements for your trip",
    privacy: "I have read the", privacyLink: "privacy information", privacyEnd: "and consent to the use of my data to respond to this request. *", send: "Send request", sending: "Sending…", sent: "Request sent successfully! I’ll review your details and reply by email within the next 24 hours.", failed: "We couldn’t send your request. Please try again later.", rateLimited: "We have received several requests from this connection. Please wait an hour before trying again or contact me by email.", invalid: "Please review the required fields and try again.", invalidContact: "Check your name and email format.", invalidDestination: "Enter a destination or trip idea.", invalidTravelers: "Check the number of adults and select an age for each child.", invalidBudget: "Select an approximate budget.", invalidPrivacy: "Please confirm the privacy consent.", period: "Approximate travel period", periodHint: "For example, the second half of April", invalidDates: "Check your dates or enter an approximate travel period.",
  },
  fr: {
    fullName: "Nom complet", email: "E-mail", emailInvalid: "Saisissez une adresse e-mail valide.", dateOrder: "La date de retour doit être postérieure à la date de départ.", phone: "Téléphone", destination: "Destination ou idée de voyage", destinationHint: "Ex. : Japon, séjour balnéaire avec enfants ou ouvert(e) aux suggestions",
    departure: "Date de départ", returning: "Date de retour", flexible: "Mes dates sont flexibles", dateRule: "Indiquez vos dates de départ et de retour ou, si elles sont flexibles, une période approximative.", travelers: "Combien de personnes voyagent ? *", adults: "Adultes *", children: "Enfants", selectAge: "Sélectionnez l’âge", adult: "adulte", adultsPlural: "adultes", year: "an", years: "ans",
    budgetTitle: "Quel est le budget approximatif par personne ? *", budgetHint: "Indiquez le montant approximatif disponible par personne pour le voyage.",
    budgets: ["Jusqu’à 500 €", "500 € – 1 000 €", "1 000 € – 1 500 €", "1 500 € – 2 000 €", "Plus de 2 000 €", "Je n’ai pas encore décidé"],
    style: "Style de voyage", styleHint: "Plage, circuit, ville…", details: "Plus de détails", detailsHint: "Partagez vos préférences ou toute exigence importante pour votre voyage",
    privacy: "J’ai lu les", privacyLink: "informations de confidentialité", privacyEnd: "et j’autorise l’utilisation de mes données pour répondre à cette demande. *", send: "Envoyer la demande", sending: "Envoi…", sent: "Demande envoyée avec succès ! Je vais examiner les informations et vous répondre par e-mail dans les prochaines 24 heures.", failed: "Impossible d’envoyer la demande. Veuillez réessayer plus tard.", rateLimited: "Nous avons reçu plusieurs demandes depuis cette connexion. Veuillez attendre une heure avant de réessayer ou me contacter par e-mail.", invalid: "Vérifiez les champs obligatoires et réessayez.", invalidContact: "Vérifiez votre nom et le format de l’adresse e-mail.", invalidDestination: "Indiquez une destination ou une idée de voyage.", invalidTravelers: "Vérifiez le nombre d’adultes et sélectionnez l’âge de chaque enfant.", invalidBudget: "Sélectionnez un budget approximatif.", invalidPrivacy: "Veuillez confirmer votre consentement à la confidentialité.", period: "Période approximative", periodHint: "Par exemple, la deuxième moitié d’avril", invalidDates: "Vérifiez les dates ou indiquez une période approximative.",
  },
}
const options=(size,make)=>Array.from({length:size},(_,i)=>make(i)).join('')
function open(trip,i){
 const c=copy[langs[lang]], offer=offers[i]
 const min=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon'}).format(new Date())
 const title=offer?safe(offer.title):t('Vamos planear a tua viagem?|Let’s plan your trip|Organisons ton voyage')
 const origins=['Lisboa|Lisbon|Lisbonne','Porto','Faro','Funchal','Ponta Delgada','Outro|Other|Autre','Ainda não sei|Undecided|À définir']
 popup(`<form class="inside" id="request" method="dialog" autocomplete="off">
 <div class="kicker" id="step" aria-live="polite"></div><h2 id="modalHeading">${title}</h2>
 <p id="feedback" role="alert" hidden></p>
 <fieldset id="one" aria-labelledby="step">
 <label class="full">${c.destination} *<input name="destination" maxlength="240" required placeholder="${t('Ex. Japão ou férias em família|E.g. Japan or a family holiday|Ex. Japon ou vacances en famille')}"></label>
 <label>${t('Partida de|Leaving from|Départ de')}<select name="origin">${origins.map(o=>`<option>${t(o)}</option>`).join('')}</select></label>
 <label>${c.style}<input name="travel_style" maxlength="120" placeholder="${t('Praia, circuito…|Beach, tour…|Plage, circuit…')}"></label>
 <label>${c.adults}<select name="adults" required>${options(20,i=>`<option value="${i+1}" ${i===1?'selected':''}>${i+1} ${i===0?c.adult:c.adultsPlural}</option>`)}</select></label>
 <label>${c.children}<select name="children_count">${options(13,i=>`<option>${i}</option>`)}</select></label>

 <div class="full" id="ages"></div>
 <label class="full checkbox"><input type="checkbox" name="date_flexible">${c.flexible}</label>
 <label data-exact>${c.departure}<span data-star> *</span><input name="departure_date" type="date" min="${min}" required></label>
 <label data-exact>${c.returning}<span data-star> *</span><input name="return_date" type="date" required aria-describedby="date-error"></label>
 <p class="full" id="date-error" role="alert" hidden>${c.dateOrder}</p>
 <label class="full" id="period-label" hidden>${c.period}<span> *</span><input name="travel_period" minlength="3" maxlength="120" placeholder="${safe(c.periodHint)}" disabled></label>
 <label class="full">${t('Orçamento por pessoa|Budget per person|Budget par personne')} *<select name="budget" required title="${safe(c.budgetHint)}">
 <option disabled selected value="">${t('Seleciona uma opção|Select an option|Sélectionne une option')}</option>
 ${budgetIds.map((id,k)=>`<option value="${id}">${c.budgets[k]}</option>`).join('')}</select></label>
 </fieldset>
 <fieldset id="two" hidden disabled aria-labelledby="step">
 <label class="full">${c.fullName} *<input name="full_name" autocomplete="name" required minlength="2" maxlength="160"></label>
 <label class="full">${c.email} *<input name="email" type="email" inputmode="email" autocomplete="email" required maxlength="254" pattern="[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}" aria-describedby="email-error"></label>
 <p class="full" id="email-error" role="alert" hidden>${c.emailInvalid}</p>
 <label class="full">${c.phone} ${t('(opcional)|(optional)|(facultatif)')}<input name="phone" type="tel" autocomplete="tel" maxlength="40"></label>
 <label class="full">${c.details}<textarea name="notes" rows="3" maxlength="3200" placeholder="${safe(c.detailsHint)}"></textarea></label>
 <label hidden aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
 <label class="full checkbox privacy-check"><input name="consent_privacy" type="checkbox" required><span>${c.privacy} <a href="/privacy.html?lang=${langs[lang]}" ${external}>${c.privacyLink}</a> ${c.privacyEnd}</span></label>
 </fieldset>
 <div class="formbar"><button type="button" class="under" data-do="back">${t('Voltar|Back|Retour')}</button><button type="submit" class="btn"></button></div></form>`)

 const form=$('#request'),el=form.elements,ages=$('#ages')
 const start=el.departure_date, end=el.return_date, flex=el.date_flexible, period=el.travel_period
 function setChildren(){
  const count=Number(el.children_count.value)
  while(ages.childElementCount>count)ages.lastElementChild.remove()
  while(ages.childElementCount<count){
   const n=ages.childElementCount+1
   const title=t(`Idade da criança ${n}|Child ${n} age|Âge de l’enfant ${n}`)
   ages.insertAdjacentHTML('beforeend',`<label>${title} *<select name="child_age_${n}" required>
   <option value="" selected disabled>${c.selectAge}</option>
   ${options(18,a=>`<option value="${a}">${a} ${a===1?c.year:c.years}</option>`)}</select></label>`)
  }
 }
 function updateDates(){
  start.required=end.required=!flex.checked
  const exact=!flex.checked||!!start.value||!!end.value
  form.querySelectorAll('[data-exact]').forEach(label=>label.hidden=!exact)
  start.disabled=end.disabled=!exact
  form.querySelectorAll('[data-star]').forEach(n=>n.hidden=flex.checked)
  $('#period-label').hidden=period.disabled=!flex.checked
  period.required=flex.checked&&(!start.value||!end.value)
  $('#period-label span').hidden=!period.required
  const p=period.value.trim()
  period.setCustomValidity(flex.checked&&(period.required||period.value)&&p.length<3?c.invalidDates:'')
  end.min=start.value?nextDate(start.value):min
  const invalid=!!(end.value&&start.value&&end.valueAsNumber<=start.valueAsNumber)
  $('#date-error').hidden=!invalid
  end.setCustomValidity(invalid?c.dateOrder:'')
  end.setAttribute('aria-invalid',String(invalid))
 }
 function checkEmail(){
  const invalid=!!el.email.value&&!el.email.validity.valid
  $('#email-error').hidden=!invalid
  el.email.setAttribute('aria-invalid',String(invalid))
 }
 function validate(){
  updateDates()
  el.full_name.setCustomValidity(el.full_name.value.trim().length<2?c.invalidContact:'')
  el.destination.setCustomValidity(!el.destination.value.trim()?c.invalidDestination:'')
 }
 if(offer){
  el.destination.value=(offer.location||offer.title).slice(0,240)
 }else if(trip)el.destination.value=trip.destination||t(trip.name)
 let touched=false
 el.email.onblur=()=>{touched=true;checkEmail()}
 el.email.oninvalid=checkEmail
 el.children_count.onchange=setChildren
 form.oninput=()=>{validate();if(touched)checkEmail()}
 form.onchange=validate
 setChildren()
 validate()
 function page(first){
  $('#one').hidden=$('#one').disabled=!first
  $('#two').hidden=$('#two').disabled=first
  $('#step').textContent=first?t('1 / 2 · A viagem|1 / 2 · Your trip|1 / 2 · Ton voyage'):t('2 / 2 · Contacto|2 / 2 · Contact|2 / 2 · Contact')
  $('.formbar .under').hidden=first
  $('.formbar .btn').textContent=first?t('Continuar|Continue|Continuer'):t('Enviar pedido|Send request|Envoyer la demande')
  panel.scrollTop=0
 }
 page(true)
 $('.formbar .under').onclick=()=>{page(true);el.destination.focus({preventScroll:true})}
 form.onsubmit=evt=>{
  evt.preventDefault()
  validate()
  if(!form.reportValidity()||el.website.value)return
  if(!$('#one').hidden){page(false);el.full_name.focus({preventScroll:true});return}
  const ages=Array.from({length:Number(el.children_count.value)},(_,k)=>Number(el['child_age_'+(k+1)].value))
  if(offer && !activeOffers().some(k=>offers[k].slug===offer.slug)){
    failure(t('A oferta já terminou. Consulta as promoções atuais.|This offer has ended. See current offers.|Cette offre a expiré. Consulte les offres en cours.'))
    return
  }
  const source=offer?'Promoção '+offer.slug:trip?.destination?'Guia · '+trip.destination:trip?'Roteiro · '+t(trip.name):'Site'
  sendRequest(form,{
    full_name:el.full_name.value.trim(), email:el.email.value.trim(), phone:el.phone.value,
    destination:el.destination.value.trim(), travel_style:el.travel_style.value,
    departure_date:start.value||null,return_date:end.value||null,date_flexible:flex.checked,
    travel_period:flex.checked?period.value.trim():null, adults:Number(el.adults.value),children_count:ages.length,
    children_ages:ages, budget:el.budget.value,consent_privacy:el.consent_privacy.checked,
    website:el.website.value, notes:[source, 'Partida: '+el.origin.value, offer?.title?.slice(0,200), el.notes.value].filter(Boolean).join('\n')
  })
 }
}
return {open}
})()

function failure(message){
 const box=$('#feedback')
 if(box){box.hidden=false;box.textContent=message;box.scrollIntoView({block:'nearest'})}
}
async function sendRequest(form,payload){
 if(form.dataset.busy)return
 const submit=form.querySelector('button[type="submit"]')
 const label=submit.textContent
 submit.disabled=true
 form.dataset.busy='1'
 submit.textContent=t('A enviar…|Sending…|Envoi…')
 $('#feedback').hidden=true
 const close=panel.querySelector('.close')
 close.disabled=true
 const prevent=e=>e.preventDefault()
 panel.addEventListener('cancel',prevent)
 try{
   const response=await fetch(endpoint,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...payload,language:langs[lang]}),signal:AbortSignal.timeout(25000)})
   const result=await response.json()
   if(!form.isConnected)return
   if(response.status===429)return failure(t('Aguarda alguns minutos antes de voltar a tentar.|Please try again in a few minutes.|Réessaie dans quelques minutes.'))
   if(!response.ok||result?.ok!==true)throw Error()
   popup('<div class="inside"><h2 id="modalHeading">'+t('Pedido recebido|Request received|Demande reçue')+'</h2><p>'+t('Obrigado. Vou analisar o teu pedido e responder por email.|Thank you. I’ll review your request and reply by email.|Merci. Je vais examiner ta demande et répondre par e-mail.')+'</p></div>')
 }catch{
   if(form.isConnected)failure(t('Não consegui confirmar a receção. Verifica os dados e tenta novamente ou contacta-me por WhatsApp.|I could not confirm receipt. Check the details and retry or contact me on WhatsApp.|Réception non confirmée. Vérifie les informations et réessaie ou contacte-moi sur WhatsApp.'))
 }finally{
   delete form.dataset.busy
   submit.disabled=close.disabled=false
   submit.textContent=label
   panel.removeEventListener('cancel',prevent)
 }
}
