function frame(){
 const links=[['promocoes',dealName],nav[0],['forum','Guias|Guides|Guides'],['seguros',insuranceName],nav[1]].map(([key,s])=>`<a href="${pathFor(key)}" ${section()===key?'aria-current="page"':''}>${t(s)}</a>`).join('')
 const cta=`<button class="btn" data-do="quote">${t(quote)}</button>`
 const header=`<header><div class="wrap bar">${brand()}<nav id="nav">${links}<a class="process-nav" href="${home()}#processo">${t(nav[2][1])}</a>${cta}</nav>
 <div class="tools"><div class="languages"><button data-do="lang" aria-expanded="false" aria-label="${t('Idioma|Language|Langue')}">${ic('globe',17)} ${langs[lang].toUpperCase()} ${ic('down',14)}</button><div id="options" hidden>${['Português','English','Français'].map((s,i)=>`<button data-do="setlang" data-id="${i}">${s}${lang===i?ic('tick',15):''}</button>`).join('')}</div></div>${cta}<button class="burger" data-do="menu" aria-label="Menu" aria-controls="nav" aria-expanded="false">${ic('menu',23)}</button></div></div></header>`
 const footer=`<footer><div class="wrap"><div class="footerHead">${brand()}<div>${links}<a href="${home()}#processo">${t(nav[2][1])}</a></div><div class="footer-social"><a href="https://www.instagram.com/tf.travel.frontiers/" ${external}>${ic('insta',21)} Instagram</a><a href="${whats()}" ${external}>${ic('chat',21)} WhatsApp</a></div></div>
 <div class="legal"><span>© 2026 Travel Frontiers · Tiago Ferreira</span><span>iCliGo · RNAVT 3301</span>
 <a href="/privacy.html?lang=${langs[lang]}">${t('Privacidade|Privacy|Confidentialité')}</a><a href="/terms.html?lang=${langs[lang]}">${t('Termos|Terms|Conditions')}</a><a href="/politica-cookies.html?lang=${langs[lang]}">Cookies</a><button id="reviewCookies">${t('Preferências|Preferences|Préférences')}</button></div></div></footer>`
return {header,footer,cta}
}
function homepage(){
 const {cta}=frame()
 return ` <section class="hero">
 <img id="scene" fetchpriority="high" src="${asset(slides[slide][0])}" alt="">
 <div class="wrap maintext"><div class="eyebrow">${t('Tiago Ferreira · Consultor de viagens|Tiago Ferreira · Travel consultant|Tiago Ferreira · Conseiller en voyages')}</div>
 <h1>${t('O Mundo,|The world,|Le monde,')}<br><em>${t('as tuas fronteiras.|your frontiers.|tes frontières.')}</em></h1>
 <p>${t('Planeio viagens à medida na Ásia e no resto do mundo. Acompanho-te desde a escolha do primeiro voo até ao regresso.|I plan tailor-made journeys across Asia and the rest of the world, at your pace, with personal support until you return home.|Je crée des voyages sur mesure en Asie et dans le monde entier, à ton rythme, et je t’accompagne jusqu’au retour.')}</p>
 <div class="row">${cta}<a class="under" href="${pathFor('viagens/japao')}">${ic('book',19)}${t('Ver um roteiro|View an itinerary|Voir un itinéraire')}</a></div></div>
 <div class="wrap base"><div class="pager">${controls('slide')}<span id="current">0${slide+1}</span><div class="track"><div style="width:${(slide+1)/3*100}%"></div></div><span>03</span></div>
 <div class="location" aria-live="polite">${ic('pin',17)} <span>${t(slides[slide][1])}</span></div></div></section>
 <div id="featured"></div>
 <section class="wrap block" id="viagens-home">
 <div class="sectionhead"><h2>${t('As minhas <em>viagens</em>|My <em>travels</em>|Mes <em>voyages</em>')}</h2><a class="under" href="${pathFor('viagens')}">${t("Ver todas as viagens|View all trips|Tous les voyages")}</a></div><div class="cards" id="cards">${tripList().split('<div class="cards">')[1].split("</a>").slice(0,3).join("</a>")}</a></div></section>
 <section id="sobre"><div class="wrap bio"><div class="photos">${img('bangkok','Tiago Ferreira · Bangkok')}${img('miyajima','Tiago Ferreira · Miyajima')}</div>
 <div><div class="eyebrow">${t(nav[1][1])}</div><h2>${t('Olá, sou o <em>Tiago.</em>|Hello, I’m <em>Tiago.</em>|Bonjour, moi c’est <em>Tiago.</em>')}</h2>
 <p>${t('Há mais de 15 anos que viajo. Já conheci mais de 40 países e tenho uma ligação especial à Ásia. O que mais gosto de fazer, mesmo antes de partir, é descobrir como aproveitar cada dia sem passar horas em deslocações.|I’ve travelled for over 15 years across more than 40 countries, with a special fondness for Asia. My favourite part starts before departure, finding ways to make the most of each day without spending it in transit.|Depuis plus de 15 ans, j’ai parcouru plus de 40 pays, avec un attachement particulier à l’Asie. Avant même de partir, j’aime chercher comment profiter de chaque journée sans la passer dans les transports.')}</p>
 <p>${t('Por vezes, vale a pena pagar um pouco mais por um hotel junto à estação. Noutras, basta trocar a ordem de duas cidades para ganhar uma tarde inteira. É este olhar que levo para a tua viagem.|Sometimes it’s worth spending a little more on a hotel near the station. Other times, swapping two cities gives you a whole afternoon back. That’s the attention I bring to your trip.|Parfois, un hôtel près de la gare vaut un petit supplément. D’autres fois, inverser deux étapes permet de gagner tout un après-midi. C’est cette attention que j’apporte à ton voyage.')}</p>
 <div class="row"><button class="btn" data-do="quote">${t('Viaja comigo|Travel with me|Voyage avec moi')}</button><a class="under" href="${pathFor('viagens')}">${t('Vê as minhas viagens|See my trips|Découvre mes voyages')}</a></div>
 <a class="under" href="${whats()}" ${external}>${ic('chat')} ${t('Fala comigo no WhatsApp|Chat on WhatsApp|Écris-moi sur WhatsApp')}</a></div></div></section>
 <section class="wrap block" id="processo"><h2>${t('Como <em>funciona</em>|How it <em>works</em>|Comment ça <em>marche</em>')}</h2>
 <div class="steps">${steps.map(([icon,title,desc])=>`<article>${ic(icon,33)}<h3>${t(title)}</h3><p>${t(desc)}</p></article>`).join('')}</div></section>
 <section class="reviews" id="opinioes"><div class="wrap"><div class="stars" aria-label="5/5">★★★★★</div><div id="review" aria-live="polite"><blockquote>“${t(reviews[0][0])}”</blockquote><strong>${reviews[0][1]}</strong> · ${reviews[0][2]}, 2025</div><div class="pair">${controls('review')}</div></div></section>
 <section class="wrap block" id="guias-home"><div class="sectionhead"><h2>${t('Guias de <em>viagem</em>|Travel <em>guides</em>|Guides de <em>voyage</em>')}</h2><a class="under" href="${pathFor('forum')}">${t('Todos os guias|All guides|Tous les guides')}${ic('book',17)}</a></div>
 <div class="cards guides">${featuredGuides()}</div></section>
 <section id="contacto"><div class="wrap"><h2>${t('Para onde queres <em>ir?</em>|Where to <em>next?</em>|Où veux-tu <em>aller ?</em>')}</h2><div class="row">${cta}<a class="under" href="${whats()}" ${external}>${ic('chat')} WhatsApp</a></div></div></section>`
}
function tripPage(i){
 const a=trips[i],gs=entries.filter(g=>g.trip===i)
 return `<section class="banner tripbanner"><img src="${asset(tripPhotos[i])}" alt="">${pageTitle(t('Roteiro de exemplo|Sample itinerary|Exemple de circuit')+' · '+a.n+' '+t(nights),a.name,a.route,`<button class="btn" data-do="quote" data-id="${i}">${t(quote)}</button>`)}</section><div class="wrap show">
 ${link('viagens',nav[0][1])}
 <div class="columns stops"><div><h2>${t('O percurso|The route|Le parcours')}</h2><p>${t(a.intro)}</p>${a.stops.map(([n,s,d],k)=>`<details ${k?'':'open'}><summary>${t(s)} <span>${n} ${t(nights)}</span>${ic('plus')}</summary><p>${t(d)}</p></details>`).join('')}</div>
 <div class="tip">${img(a.portrait||a.img)}<h3>${t('A minha sugestão|My recommendation|Mon conseil')}</h3><p>${t(a.tip)}</p>${link('seguros',insuranceName)}</div></div>
 ${gs.length?`<h2>${t(journal)}</h2><div class="cards">${gs.map(guideCard).join('')}</div>`:''}</div>`
}
const docs='https://promo.travelfrontiers.pt/documentos-pre-contratuais/seguro-'
const plusPDF='https://static1.squarespace.com/static/55e8bfa0e4b0440921dce9a1/t/6a2c449053e0ce5e94c37577/1781286032119/02+-+IPC+%2B+CG317+-+Plus.pdf#page=14'
const fileLink=(src,name)=>`<a href="${src}" ${external}>${ic('file',19)}<span>${t(name)}</span><small>PDF · PT</small></a>`
function plusLevels(){
 const rows=[
 ['Despesas médicas no estrangeiro|Medical expenses abroad|Frais médicaux à l’étranger',10000,30000,100000],
 ['Cancelamento antecipado ou alteração|Cancellation before departure or change of trip|Annulation avant le départ ou modification',2500,5000,10000],
 ['Interrupção da viagem|Trip interruption|Interruption du voyage',1250,2500,5000],
 ['Bagagem|Luggage|Bagages',1500,2500,5000],
 ['Equipamento profissional|Professional equipment|Matériel professionnel',null,1000,2000],
 ['Busca e resgate|Search and rescue|Recherche et sauvetage',1500,2500,5000],
 ['Responsabilidade civil na vida privada|Personal liability|Responsabilité civile vie privée',25000,50000,50000],
 ['Morte ou invalidez permanente por acidente|Accidental death or permanent disability|Décès ou invalidité permanente par accident',60000,90000,120000]
 ]
 const plans=['Silver','Gold','Platinum']
 const amount=n=>n===null?'—':String(n).replace(/(\d)(?=\d{3}$)/,'$1\u00a0')+'\u00a0€'
 return `<section class="plusLevels" aria-labelledby="plusTitle">
 <div class="kicker">${t('Modalidade Plus|Plus cover|Formule Plus')}</div>
 <h2 id="plusTitle">${t('Silver, Gold ou <em>Platinum?</em>|Silver, Gold or <em>Platinum?</em>|Silver, Gold ou <em>Platinum ?</em>')}</h2>
 <p>${t('Compara os limites de proteção de cada plano.|Compare the coverage limits of each plan.|Compare les plafonds de garantie de chaque formule.')}</p>
 <table aria-labelledby="plusTitle" aria-describedby="plusNote">
 <thead><tr><th scope="col">${t('Cobertura|Cover|Garantie')}</th>${plans.map(n=>`<th scope="col">${n} <span>Plus</span></th>`).join('')}</tr></thead>
 <tbody>${rows.map(([label,...values])=>`<tr><th scope="row">${t(label)}</th>${values.map(n=>`<td>${amount(n)}</td>`).join('')}</tr>`).join('')}</tbody></table>
 <small id="plusNote">${t('O traço indica que a cobertura não consta do certificado de referência. Consulta o certificado da tua viagem para confirmar limites, franquias, condições e exclusões.|A dash means the cover is not listed in the sample certificate. Check your own certificate for limits, excesses, terms and exclusions.|Un tiret indique une garantie non mentionnée dans le certificat de référence. Consulte ton certificat pour vérifier les plafonds, franchises, conditions et exclusions.')}</small></section>`
}
function coverPage(){
 const rows=[
 ['Antes da partida|Before departure|Avant le départ',
 'Inclui cancelamento antecipado por motivos previstos na apólice, com uma cobertura de base e garantias específicas de força maior.|Includes cancellation for reasons listed in the policy, with basic cover and specific force majeure provisions.|Inclut l’annulation pour les motifs prévus au contrat, avec une garantie de base et des dispositions spécifiques en cas de force majeure.',
 'Alarga os motivos de cancelamento e prevê também despesas de alteração da viagem. Exige um motivo coberto e comprovativos.|Extends the list of cancellation reasons and can also cover the cost of changing your trip. You need a covered reason and supporting documents.|Élargit les motifs d’annulation et peut aussi couvrir les frais de modification du voyage. Un motif garanti et des justificatifs sont nécessaires.'],
 ['Se tiveres de voltar mais cedo|If you need to return early|Si tu dois rentrer plus tôt',
 'O resumo do Normal não indica uma garantia própria para interrupção da viagem. A assistência em viagem é uma cobertura diferente.|The Normal summary does not list a separate trip interruption benefit. Travel assistance is a different benefit.|Le résumé Normal ne mentionne pas de garantie distincte pour l’interruption du voyage. L’assistance est une garantie différente.',
 'O Silver Plus, por exemplo, prevê uma garantia de interrupção com um limite próprio. O motivo do regresso tem de estar previsto na apólice.|Silver Plus, for example, includes a separate limit for trip interruption. The reason for returning must be covered.|Silver Plus prévoit par exemple une garantie interruption avec son propre plafond. Le motif du retour doit être couvert.'],
 ['Saúde e bagagem|Health and luggage|Santé et bagages',
 'Inclui despesas médicas e proteção em caso de roubo ou extravio de bagagem, dentro dos limites do seguro base.|Includes medical expenses and cover for stolen or lost luggage, within the limits of the basic policy.|Couvre les frais médicaux ainsi que le vol ou la perte de bagages dans les limites du contrat de base.',
 'Os limites dependem do plano escolhido. No exemplo Silver Plus, tanto as despesas médicas no estrangeiro como a bagagem têm limites superiores aos do Normal.|Limits depend on the plan. In the Silver Plus example, both medical expenses abroad and luggage have higher limits than under Normal.|Les plafonds dépendent de la formule. Dans l’exemple Silver Plus, les plafonds des frais médicaux à l’étranger et des bagages sont supérieurs à ceux de Normal.']
 ]
 return `<section class="insurance"><div class="wrap"><div><div class="eyebrow">${t('Seguro de viagem|Travel insurance|Assurance voyage')}</div><h1>${t('Normal ou <em>Plus?</em>|Normal or <em>Plus?</em>|Normal ou <em>Plus ?</em>')}</h1><p>${t('O Normal já inclui proteção em caso de cancelamento. O Plus alarga os motivos cobertos e acrescenta proteção se tiveres de alterar ou interromper a viagem.|Normal already covers certain cancellations. Plus covers more reasons and adds protection if you need to change or interrupt your trip.|Normal couvre déjà certaines annulations. Plus élargit les motifs couverts et ajoute une protection en cas de modification ou d’interruption du voyage.')}</p></div>${img('pic5')}</div></section>
 <div class="wrap protect">
 <section class="policyGrid" aria-label="${t('Comparar coberturas|Compare cover|Comparer les garanties')}">
 <div class="policyRow policyHead"><div></div><div><div class="kicker">${t('Seguro habitual|Usual cover|Assurance habituelle')}</div><h2>Normal</h2></div><div><div class="kicker">${t('Opção facultativa|Optional upgrade|Option facultative')}</div><h2>Plus</h2></div></div>
 ${rows.map(([key,n,p])=>`<div class="policyRow"><h3>${t(key)}</h3><p><strong>Normal</strong>${t(n)}</p><p><strong>Plus</strong>${t(p)}</p></div>`).join('')}
 </section>
 ${plusLevels()}
 <div class="compareline"><div><h3>${t('Seguro para a tua viagem|Insurance for your trip|Assurance pour ton voyage')}</h3><p>${t('Escolhe Normal ou Plus e recebe a tua cotação por email.|Choose Normal or Plus and receive your quote by email.|Choisis Normal ou Plus et reçois ton devis par e-mail.')}</p></div>${act('insurance',askCover)}</div>
 <div class="columns"><div><h2>${t('Antes de <em>escolher</em>|Before you <em>choose</em>|Avant de <em>choisir</em>')}</h2>
 ${fold('E se a empresa me mudar as férias?|What if my employer changes my leave?|Et si mon employeur modifie mes congés ?', 'O Plus prevê esta situação se a alteração for imposta depois de contratares o seguro, coincidir com a viagem e for comprovada pela empresa. Há exclusões, nomeadamente para sócios e familiares. No Normal, confirma se o motivo consta das tuas condições antes de contares com um reembolso.|Plus can cover a change imposed after you take out the policy if it overlaps your trip and your employer provides proof. Exclusions apply, including for business owners and relatives. For Normal, check the policy before relying on reimbursement.|Plus peut couvrir un changement imposé après la souscription, qui coïncide avec le voyage et que l’employeur justifie. Des exclusions existent, notamment pour les associés et leurs proches. Pour Normal, vérifie le contrat avant de compter sur un remboursement.')}
 ${fold('E se simplesmente mudar de ideias?|What if I just change my mind?|Et si je change simplement d’avis ?', 'Mudar de ideias, por si só, não dá direito a reembolso em nenhuma das modalidades. O motivo tem de estar previsto na apólice.|Neither option covers a change of mind alone. The policy must cover your reason.|Changer d’avis ne suffit pour aucune des deux formules. Le motif doit être prévu au contrat.')}
 ${fold('O que quer dizer Silver Plus?|What does Silver Plus mean?|Que signifie Silver Plus ?', 'Silver identifica o nível de cobertura. Plus identifica a proteção alargada de cancelamento. Confirma os limites e as exclusões no certificado da tua viagem.|Silver identifies the level of cover. Plus identifies extended cancellation protection. Check your certificate for limits and exclusions.|Silver indique le niveau de couverture. Plus désigne la garantie annulation étendue. Consulte les plafonds et exclusions de ton certificat.')}
 ${fold('E se o operador me devolver uma parte?|What if the operator gives me a partial refund?|Et si le voyagiste me rembourse en partie ?', 'A seguradora só avalia a parte que não conseguiste recuperar. O reembolso depende do motivo, dos comprovativos, dos limites e das exclusões da apólice.|The insurer assesses only the unrecovered portion. Reimbursement depends on the reason, evidence, limits and exclusions.|L’assureur examine uniquement la partie non récupérée. Le remboursement dépend du motif, des justificatifs, des plafonds et des exclusions.')}
 ${fold('Quando devo pedir a cotação?|When should I request a quote?|Quand demander un devis ?','Pede-a antes de confirmares a viagem. O prazo para contratar pode depender da reserva e da data em que começam as despesas de cancelamento.|Before confirming your trip. The deadline may depend on the booking and when cancellation charges start.|Avant de confirmer ton voyage. Le délai peut dépendre de la réservation et du début des frais d’annulation.')}
 </div><div class="documents"><h3>${t('Documentos do seguro|Policy documents|Documents d’assurance')}</h3>
 ${fileLink(docs+'basic','Normal · Garantias e capitais|Normal · Cover and limits|Normal · Garanties et plafonds')}
 ${fileLink(docs+'silver-plus','Silver Plus · Exemplo de certificado|Silver Plus · Sample certificate|Silver Plus · Exemple de certificat')}
 ${fileLink(docs+'plus-nota','Plus · Nota informativa|Plus · Information sheet|Plus · Note d’information')}
 ${fileLink(plusPDF,'Plus · Motivos e condições|Plus · Reasons and terms|Plus · Motifs et conditions')}
 <small>${t('Documentos de referência de cada modalidade. Prevalecem o certificado e as condições da tua apólice, incluindo prazos, franquias e exclusões.|Reference documents for each option. Your certificate and policy terms apply, including deadlines, excesses and exclusions.|Documents de référence de chaque formule. Le certificat et le contrat font foi, y compris les délais, franchises et exclusions.')}</small></div></div></div>`
}
function journalPage(){
 return `<div class="wrap journal"><div class="sectionhead"><h1>${t('Guias e <em>inspiração</em>|Guides &amp; <em>inspiration</em>|Guides et <em>inspiration</em>')}</h1><label class="search">${ic('search')}<input type="search" aria-label="${t(journal)}" id="search" value="${safe(query)}" placeholder="${t('Pesquisar por destino ou tema|Search by destination or topic|Destination ou thème')}"></label></div>
 <div id="topics">${tabs(topics(),topic,'topic')}</div>
 <div id="archive">${archive()}</div></div>`
}
