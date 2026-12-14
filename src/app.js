const $ = (selector, root = document) => root.querySelector(selector);
const money = (n) => `KSh ${Number(n || 0).toLocaleString('en-KE')}`;
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const typeLabel = (type) => ({sale:'For sale',rent:'For rent',short_stay:'Short stay'}[type] || type);
const categoryLabel = (category) => ({apartment:'Apartment',house:'House',villa:'Villa',airbnb:'Airbnb',land:'Land',plot:'Plot',commercial:'Commercial',office:'Office'}[category] || category);
const amenityCatalog = {
  apartment:['24-hour security','Access control','Backup generator','Balcony','CCTV','Children’s play area','Clubhouse','Elevator / lift','Fibre internet ready','Fire safety system','Gym / fitness centre','Intercom','Kitchen appliances','Laundry area','On-site management','Parking','Rooftop terrace','Shared garden','Swimming pool','Visitor parking','Water storage','Wheelchair access'],
  house:['Alarm system','Balcony / veranda','Borehole','CCTV','Covered parking','Dining area','En-suite bedrooms','Fibre internet ready','Fireplace','Fitted kitchen','Garage','Garden','Gated community','Generator','Laundry area','Maid’s room','Outdoor kitchen / BBQ','Parking','Perimeter wall / fence','Pet-friendly','Solar water heating','Swimming pool','Water storage','Wheelchair access'],
  villa:['Alarm system','Balcony / terrace','Borehole','CCTV','Covered parking','Dining area','En-suite bedrooms','Fibre internet ready','Fitted kitchen','Garden','Gated community','Generator','Housekeeping','Laundry area','Maid’s quarters','Outdoor kitchen / BBQ','Parking','Perimeter wall / fence','Pet-friendly','Private pool','Solar water heating','Staff accommodation','Water storage'],
  airbnb:['Air conditioning','Airport transfer','Balcony','Breakfast available','Cleaning service','Dedicated workspace','Dishwasher','Fibre Wi-Fi','Free parking','Fully equipped kitchen','Heating','Hot tub','Housekeeping','Laundry / washer','Linen and towels','Outdoor space','Pet-friendly','Pool','Self check-in','Smart TV / streaming','Smoke alarm','Water storage'],
  land:['All-weather road access','Electricity available','Fenced / gated','Flat terrain','Freehold title deed','Leasehold title deed','Perimeter wall','Ready title','Road frontage','Sewer connection','Survey map available','Water connection','Water on site','Zoning approved'],
  plot:['All-weather road access','Electricity available','Fenced / gated','Flat terrain','Freehold title deed','Leasehold title deed','Perimeter wall','Ready title','Road frontage','Sewer connection','Survey map available','Water connection','Water on site','Zoning approved'],
  commercial:['Air conditioning','Backup generator','Building management','CCTV','Conference room','Elevator / lift','Emergency exits','Fibre internet','Fire safety system','Kitchen / canteen','Loading bay','Meeting rooms','Open-plan layout','Parking','Reception area','Retail frontage','Security','Service lift','Storage area','Visitor parking','Water storage'],
  office:['Air conditioning','Backup generator','Boardroom','CCTV','Conference room','Elevator / lift','Emergency exits','Fibre internet','Fire safety system','Kitchen / kitchenette','Meeting rooms','Open-plan layout','Parking','Reception area','Security','Server room','Shared workspace','Storage area','Visitor parking','Water storage','Wheelchair access']
};
const roomsApplyTo = new Set(['apartment','house','villa','airbnb']);
function amenitiesForCategory(category) {
  const saved=(state.adminData?.listings||[]).filter((listing)=>listing.category===category).flatMap((listing)=>listing.amenities||[]);
  return [...new Set([...(amenityCatalog[category]||[]),...saved])];
}
function amenityDropdown(category, selected = []) {
  const options=amenitiesForCategory(category);
  const extra=selected.filter((item)=>!options.includes(item));
  const checkbox=(item,group)=>`<label class="amenity-option"><input type="checkbox" name="amenities" value="${escapeHtml(item)}" data-amenity ${selected.includes(item)?'checked':''}><span>${escapeHtml(item)}</span></label>`;
  return `<details class="amenity-dropdown"><summary><span class="amenity-summary-label">Choose amenities</span><span class="amenity-count">${selected.length} selected</span><span class="amenity-chevron">⌄</span></summary><div class="amenity-menu"><label class="amenity-search-wrap"><span>⌕</span><input type="search" class="amenity-search" placeholder="Search ${escapeHtml(categoryLabel(category).toLowerCase())} amenities" aria-label="Search amenities"></label><div class="amenity-options">${options.map((item)=>checkbox(item,'category')).join('')}</div>${extra.length?`<div class="amenity-extra-title">Saved custom amenities</div><div class="amenity-options">${extra.map((item)=>checkbox(item,'custom')).join('')}</div>`:''}<div class="amenity-custom"><input type="text" class="amenity-custom-input" maxlength="80" placeholder="Add another amenity"><button type="button" class="btn outline small" data-add-amenity>Add</button></div></div></details><div class="selected-amenities" aria-live="polite">${selected.map((item)=>`<span>${escapeHtml(item)}</span>`).join('')}</div>`;
}
const countyCatalog = __COUNTY_CATALOG__;
const state = { listings: [], session: {authenticated:false, role:'customer'}, toastTimer:null, liveTimer:null, lastInquiryTotal:null, adminData:null };
const sessionChannel=typeof BroadcastChannel==='function'?new BroadcastChannel('taftaf-admin-session'):null;
let sessionRequestNumber=0,renderNumber=0,sessionTimer,sessionDeadline=0,activityTimer,lastActivityRequest=-Infinity;
const adminRole = document.body.dataset.adminArea;
const adminRoot = adminRole?location.pathname.split('/').slice(0,3).join('/'):'';
const adminPath = (section='') => `${adminRoot}${section?`/${section}`:''}`;
const isAdminPath = (path) => Boolean(adminRoot&&(path===adminRoot||path.startsWith(`${adminRoot}/`)));
const canManageMarketplace = () => state.session.role===adminRole&&!state.session.mustChangePassword;
const showDashboardLink = () => state.session.authenticated&&!state.session.mustChangePassword&&performance.now()<sessionDeadline;

async function api(path, options = {}) {
  const isForm = options.body instanceof FormData;
  const response = await fetch(path, { credentials:'same-origin', cache:'no-store', ...options, headers:{ ...(options.body && !isForm ? {'content-type':'application/json'} : {}), ...(options.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if(!response.ok){
    const error=new Error(payload.error||'The request could not be completed.');
    error.status=response.status;
    throw error;
  }
  return payload;
}

function setSession(session){
  if(state.session.username!==session.username)state.lastInquiryTotal=null;
  state.session=session;
  clearTimeout(sessionTimer);
  const expiresIn=(Number(session.expiresAt)-Number(session.serverTime))*1000;
  sessionDeadline=session.authenticated&&expiresIn>0?performance.now()+expiresIn:0;
  if(sessionDeadline)sessionTimer=setTimeout(checkSession,expiresIn+250);
  document.querySelectorAll('[data-admin-nav]').forEach(link=>link.hidden=!showDashboardLink());
}

async function refreshSession(activity=false){
  const number=++sessionRequestNumber;
  const session=await api(activity?'/api/session/activity':'/api/session',activity?{method:'POST'}:{});
  if(number===sessionRequestNumber)setSession(session);
  return state.session;
}

async function checkSession(activity=false){
  const previous=state.session;
  try{await refreshSession(activity===true);}
  catch{if(performance.now()>=sessionDeadline)setSession({authenticated:false,role:'customer'});}
  const changed=previous.authenticated!==state.session.authenticated||previous.username!==state.session.username||previous.mustChangePassword!==state.session.mustChangePassword;
  if(changed&&isAdminPath(location.pathname)){
    document.querySelector('[data-admin-dialog]')?.close();
    document.querySelector('.modal-backdrop .modal-x')?.click();
    await render();
  }
}

function noteAdminActivity(event){
  if(!event.isTrusted||!state.session.authenticated||document.visibilityState!=='visible')return;
  clearTimeout(activityTimer);
  const touch=()=>{
    if(state.session.authenticated&&document.visibilityState==='visible'){
      lastActivityRequest=performance.now();
      checkSession(true);
    }
  };
  if(performance.now()-lastActivityRequest>=15_000)touch();
  else activityTimer=setTimeout(touch,1200);
}
function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => element.classList.remove('show'), 3200);
}
function go(path) { history.pushState({}, '', path); render(); window.scrollTo({top:0,behavior:'instant'}); }
function logo() { return `<a class="brand" href="/" data-go="/"><span class="brandmark" aria-hidden="true"><img src="__TAFTAF_LOGO_DATA__" alt=""></span><span class="brand-word"><span class="brand-name">TAF<span>TAF</span></span><span class="brand-caption">COMMERCIAL AGENCY</span></span></a>`; }
function header() {
  return `<header class="topbar"><div class="wrap nav">${logo()}<nav class="navlinks"><a href="/properties" data-go="/properties">Properties</a><a href="/properties?type=sale" data-go="/properties?type=sale">Buy</a><a href="/properties?type=rent" data-go="/properties?type=rent">Rent</a><a href="/properties?type=short_stay" data-go="/properties?type=short_stay">Stays</a><a href="/properties?category=commercial" data-go="/properties?category=commercial">Commercial</a></nav><a class="nav-login" href="/admin" data-admin-nav ${showDashboardLink()?'':'hidden'}>Admin dashboard</a><button class="menu-btn" id="menuToggle" aria-label="Open menu">☰</button><nav id="mobileNav" class="mobile-nav"><a href="/properties" data-go="/properties">All properties</a><a href="/properties?type=sale" data-go="/properties?type=sale">Buy</a><a href="/properties?type=rent" data-go="/properties?type=rent">Rent</a><a href="/properties?type=short_stay" data-go="/properties?type=short_stay">Stays</a><a href="/properties?category=commercial" data-go="/properties?category=commercial">Commercial</a></nav></div></header>`;
}
const facebookUrl='https://www.facebook.com/tech.by.lm';
const instagramUrl='https://www.instagram.com/taftaf_commercialke/';
const playStoreUrl='https://play.google.com/store/apps/details?id=ke.co.taftaf.app&pcampaignid=web_share';

const externalIcons={
  facebook:'<path fill="currentColor" d="M14 22v-9h3l.5-4H14V7c0-1 .3-2 2-2h2V2h-3c-4 0-6 2.3-6 5.6V9H6v4h3v9z"/>',
  instagram:'<g fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/></g><circle cx="17.5" cy="6.7" r="1.25" fill="currentColor"/>',
  app:'<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 3 16 9-16 9z"/><path d="m4.4 3.8 9.3 9.2m-9.3 7.2 9.3-9.2"/></g>'
};

function externalLink(url,label,icon,className=''){
  return `<a class="external-link${className?` ${className}`:''}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><svg class="external-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${externalIcons[icon]}</svg><span>${label}</span></a>`;
}

function socialLinks(){
  return `${externalLink(facebookUrl,'Facebook','facebook')}${externalLink(instagramUrl,'Instagram','instagram')}`;
}

function footer() {
  return `<footer class="footer"><div class="wrap"><div class="footer-grid"><div>${logo()}<p>Kenya's marketplace for homes, land, short stays and commercial property. Find the right space with TAFTAF.</p></div><div><h4>EXPLORE</h4><div class="footlinks"><a href="/properties?category=apartment" data-go="/properties?category=apartment">Apartments</a><a href="/properties?category=house" data-go="/properties?category=house">Houses</a><a href="/properties?category=land" data-go="/properties?category=land">Land & plots</a><a href="/properties?category=commercial" data-go="/properties?category=commercial">Commercial</a></div></div><div><h4>CONTACT</h4><div class="footlinks footer-contacts"><a href="mailto:info@taftaf.co.ke">info@taftaf.co.ke</a><a href="mailto:ceo@taftaf.co.ke">ceo@taftaf.co.ke</a><a href="tel:+254726548454">0726 548 454</a><a href="tel:+254762548454">0762 548 454</a><address>Uhuru Plaza 5th Floor, Kisii Town, Kenya</address></div></div><div><h4>FOLLOW TAFTAF</h4><div class="footlinks">${socialLinks()}${externalLink(playStoreUrl,'TAFTAF App','app')}</div></div></div><div class="copyright"><span>© 2026 TAFTAF Commercial Agency. All rights reserved.</span><span>Find it. Own it. Live it.</span></div></div></footer>`;
}

function appPromotion(){
  return `<section class="section" aria-labelledby="appPromoTitle"><div class="wrap"><div class="app-promo">
    <div class="app-promo-copy">
      <h2 id="appPromoTitle">Find your next place on the TAFTAF app</h2>
      <p>Explore homes, land and commercial spaces across Kenya. When a property catches your eye, message the owner directly in the app.</p>
      <div class="app-promo-actions">${externalLink(playStoreUrl,'Get the TAFTAF app on Google Play','app','btn app-download')}<button class="btn app-contact" type="button" id="contactTaftaf" aria-haspopup="dialog">Contact TAFTAF</button></div>
      <div class="app-promo-links">${socialLinks()}</div>
    </div>
    <a class="app-phone" href="${escapeHtml(playStoreUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Download the TAFTAF app on Google Play">
      <span class="app-phone-screen">
        <span class="app-phone-speaker" aria-hidden="true"></span>
        <span class="app-phone-brand"><img src="__TAFTAF_LOGO_DATA__" alt="" width="32" height="32"> TAFTAF</span>
        <strong class="app-phone-title">Get the app</strong>
        <img class="app-phone-qr" src="__TAFTAF_APP_QR__" alt="QR code for the TAFTAF app" width="196" height="196" loading="lazy">
        <span class="app-phone-action">Scan or tap to install</span>
        <span class="app-phone-home" aria-hidden="true"></span>
      </span>
    </a>
  </div></div></section>`;
}
function propertyCard(property) {
  const image=property.img||'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1100&q=85';
  return `<article class="property-card"><a class="card-img" href="/properties/${encodeURIComponent(property.id)}" data-go="/properties/${encodeURIComponent(property.id)}"><img src="${escapeHtml(image)}" alt="${escapeHtml(property.title)}" loading="lazy"><span class="badge">${escapeHtml(typeLabel(property.type))}</span>${property.featured?'<span class="featured">Featured</span>':''}</a><div class="card-body"><div class="price">${money(property.price)}${property.period?` <small>/ ${escapeHtml(property.period)}</small>`:''}</div><a href="/properties/${encodeURIComponent(property.id)}" data-go="/properties/${encodeURIComponent(property.id)}"><h3>${escapeHtml(property.title)}</h3></a><div class="place">${escapeHtml(propertyLocation(property))}</div><div class="features">${property.beds?`<span>▣ ${property.beds} beds</span>`:''}${property.baths?`<span>◉ ${property.baths} baths</span>`:''}<span>⌂ ${escapeHtml(property.size || '')}</span></div></div></article>`;
}
function emptyState(title, text) { return `<div class="empty"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></div>`; }
function countyOptions(selected='',placeholder='All counties'){
  return `<option value="">${placeholder}</option>${countyCatalog.counties.map(county=>
    `<option value="${escapeHtml(county)}"${county===selected?' selected':''}>${escapeHtml(county)}</option>`).join('')}`;
}

function propertyLocation(property){
  return [...new Set([property.place,property.city,property.county].filter(Boolean))].join(', ');
}
function home() {
  const featured = state.listings.filter((listing) => listing.featured).slice(0,3);
  const recent = state.listings.slice(0,6);
  const categories = [['▤','Apartments','apartment'],['⌂','Houses','house'],['⌑','Villas','villa'],['☼','Short stays','airbnb'],['▱','Land','land'],['▧','Plots','plot'],['▦','Commercial','commercial'],['▥','Offices','office']];
  return `${header()}<main><section class="hero"><div class="wrap hero-inner"><div class="eyebrow">Kenya's property marketplace</div><h1>Find it. Own it.<br><em>Live it.</em></h1><p class="hero-copy">Explore homes, land, short stays and commercial spaces across Kenya.</p><form class="searchbox" id="homeSearch"><div class="tabs" id="homeTabs"><button class="tab active" type="button" data-type="">All</button><button class="tab" type="button" data-type="sale">Buy</button><button class="tab" type="button" data-type="rent">Rent</button><button class="tab" type="button" data-type="short_stay">Short stay</button></div><div class="searchrow"><div class="field"><label for="homeQuery">LOCATION OR KEYWORD</label><input id="homeQuery" name="q" placeholder="Try Kilimani, land, 3 bedroom…"></div><div class="field"><label for="homeCategory">CATEGORY</label><select id="homeCategory" name="category"><option value="">Any property type</option>${Object.entries({apartment:'Apartments',house:'Houses',villa:'Villas',airbnb:'Short stays',land:'Land',plot:'Plots',commercial:'Commercial',office:'Offices'}).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></div><div class="field"><label for="homeCounty">COUNTY</label><select id="homeCounty" name="county">${countyOptions()}</select></div><button class="btn primary" type="submit">Search properties</button></div></form><div class="hero-stats"><div class="stat"><strong>${state.listings.length}</strong><span>Available properties</span></div><div class="stat"><strong>Kenya</strong><span>Nationwide search</span></div><div class="stat"><strong>Direct</strong><span>Talk to our team</span></div></div></div></section><section class="section"><div class="wrap"><div class="section-head"><div><div class="kicker">Browse by type</div><h2>What are you looking for?</h2></div><a class="text-link" href="/properties" data-go="/properties">Browse all properties</a></div><div class="category-grid">${categories.map(([icon,label,slug])=>`<a class="category-card" href="/properties?category=${slug}" data-go="/properties?category=${slug}"><span class="cat-icon">${icon}</span><strong>${label}</strong><span>Explore listings</span></a>`).join('')}</div></div></section><section class="section soft"><div class="wrap"><div class="section-head"><div><div class="kicker">Hand-picked</div><h2>Featured properties</h2></div><a class="text-link" href="/properties" data-go="/properties">View all listings</a></div><div class="cards">${featured.length?featured.map(propertyCard).join(''):emptyState('Featured listings are on the way','Check back soon or browse all available properties.')}</div></div></section><section class="section"><div class="wrap"><div class="section-head"><div><div class="kicker">The latest</div><h2>New on the market</h2></div></div><div class="cards fresh-grid">${recent.length?recent.map(propertyCard).join(''):emptyState('No listings yet','Our team is preparing the first verified properties for the marketplace.')}</div></div></section>${appPromotion()}</main>${footer()}`;
}
function propertiesPage() {
  const params = new URLSearchParams(location.search);
  const query = params.get('q') || '';
  const type = params.get('type') || '';
  const category = params.get('category') || '';
  const county = params.get('county') || '';
  const listings = state.listings;
  return `${header()}<main><section class="page-title"><div class="wrap"><div class="eyebrow">Marketplace</div><h1>Find your next property</h1><p>${listings.length} ${listings.length===1?'listing':'listings'} available</p></div></section><div class="wrap listing-layout"><aside class="filters"><h3>Refine your search</h3><form id="filterForm"><div class="filter-group"><label for="filterQuery">SEARCH</label><input id="filterQuery" name="q" value="${escapeHtml(query)}" placeholder="Area, keyword or title"></div><div class="filter-group"><label for="filterType">PURPOSE</label><select id="filterType" name="type"><option value="">All purposes</option><option value="sale" ${type==='sale'?'selected':''}>Buy</option><option value="rent" ${type==='rent'?'selected':''}>Rent</option><option value="short_stay" ${type==='short_stay'?'selected':''}>Short stay</option></select></div><div class="filter-group"><label for="filterCategory">CATEGORY</label><select id="filterCategory" name="category"><option value="">All categories</option>${Object.entries({apartment:'Apartments',house:'Houses',villa:'Villas',airbnb:'Short stays',land:'Land',plot:'Plots',commercial:'Commercial',office:'Offices'}).map(([value,label])=>`<option value="${value}" ${category===value?'selected':''}>${label}</option>`).join('')}</select></div><div class="filter-group"><label for="filterCounty">COUNTY</label><select id="filterCounty" name="county">${countyOptions(county)}</select></div><button class="btn primary full small" type="submit">Apply filters</button><a class="btn outline full small" href="/properties" data-go="/properties">Clear filters</a></form></aside><section><div class="results-top"><span>Showing <strong>${listings.length}</strong> properties</span></div><div class="cards results-grid">${listings.length?listings.map(propertyCard).join(''):emptyState('No properties match','Try removing a filter, or check back as new listings are added.')}</div></section></div></main>${footer()}`;
}
function propertyContactCard(property){
  const {name,email,phone}=property.contact;
  const note=encodeURIComponent(`Hello, I am interested in ${property.title}`);
  const recipient=encodeURIComponent(email).replace('%40','@');
  const call=phone?`<a class="btn primary full" href="tel:${escapeHtml(phone)}">Call ${escapeHtml(phone)}</a>
    <a class="btn outline full" target="_blank" rel="noopener" href="https://wa.me/${escapeHtml(phone.slice(1))}?text=${note}">WhatsApp</a>`:'';
  return `<aside class="contact-card"><div class="kicker">Listed by</div><h3>${escapeHtml(name)}</h3><p>Ask about the property or arrange a viewing.</p>
    <div class="price">${money(property.price)}${property.period?` <small>/ ${escapeHtml(property.period)}</small>`:''}</div>
    ${call}<a class="btn ${phone?'outline':'primary'} full contact-email" href="mailto:${recipient}?subject=${encodeURIComponent(property.title)}">${escapeHtml(email)}</a>
    <button class="btn outline full" data-inquiry="${escapeHtml(property.id)}">Send an inquiry</button></aside>`;
}

function detailPage(id) {
  const property = state.listings.find((item) => item.id===id);
  if (!property) return `${header()}<main class="wrap section"><h1>Property not found</h1><p>This listing is no longer available.</p><a class="btn primary" href="/properties" data-go="/properties">Browse properties</a></main>${footer()}`;
  const similar = state.listings.filter((item)=>item.id!==property.id && (item.category===property.category || item.city===property.city)).slice(0,3);
  const photos=property.images?.length?property.images.map(image=>({url:image.url,id:image.id})):property.img?[{url:property.img,id:'cover'}]:[];
  const cover=photos[0]?.url||'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1100&q=85';
  return `${header()}<main class="wrap detail"><div class="crumb"><a href="/properties" data-go="/properties">Properties</a> / ${escapeHtml(categoryLabel(property.category))}</div><div class="detail-grid"><article><div class="detail-img gallery-main"><img id="galleryMain" src="${escapeHtml(cover)}" alt="${escapeHtml(property.title)}"><span class="badge">${escapeHtml(typeLabel(property.type))} · ${escapeHtml(categoryLabel(property.category))}</span></div>${photos.length>1?`<div class="gallery-thumbs">${photos.map((image,index)=>`<button type="button" data-gallery-image="${escapeHtml(image.url)}" aria-label="View property photo ${index+1}" class="${index===0?'active':''}"><img src="${escapeHtml(image.url)}" alt=""></button>`).join('')}</div>`:''}<h1 class="detail-title">${escapeHtml(property.title)}</h1><div class="detail-location">${escapeHtml(propertyLocation(property))} · ${escapeHtml(property.address)}</div><div class="detail-price">${money(property.price)} <small>${property.period?`/ ${escapeHtml(property.period)}`:''}</small></div><div class="detail-facts">${property.beds?`<div><strong>${property.beds}</strong><span>Bedrooms</span></div>`:''}${property.baths?`<div><strong>${property.baths}</strong><span>Bathrooms</span></div>`:''}<div><strong>${escapeHtml(property.size)}</strong><span>Size</span></div></div><h2>About this property</h2><p class="detail-copy">${escapeHtml(property.desc)}</p><h2>Amenities</h2><div class="amenities">${(property.amenities||[]).map((amenity)=>`<span class="amenity">✓ ${escapeHtml(amenity)}</span>`).join('')}</div></article>${propertyContactCard(property)}</div><section class="section" style="padding-bottom:10px"><div class="section-head"><div><div class="kicker">Keep exploring</div><h2>Similar properties</h2></div><a class="text-link" href="/properties?category=${encodeURIComponent(property.category)}" data-go="/properties?category=${encodeURIComponent(property.category)}">View more</a></div><div class="cards">${similar.map(propertyCard).join('')}</div></section></main>${footer()}`;
}
function inquiryDialog(property) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `<section class="modal" role="dialog" aria-modal="true" aria-labelledby="inquiryTitle"><button class="modal-x" type="button" aria-label="Close">×</button><div class="eyebrow" style="color:var(--brand-red)">Property inquiry</div><h2 id="inquiryTitle">Ask about this property</h2><p>${escapeHtml(property.title)} · ${money(property.price)}</p><form id="inquiryForm"><div class="formrow"><label for="inquiryName">Your name</label><input id="inquiryName" name="name" required maxlength="100" autocomplete="name"></div><div class="formrow"><label for="inquiryEmail">Email</label><input id="inquiryEmail" name="email" type="email" required maxlength="254" autocomplete="email"></div><div class="formrow"><label for="inquiryPhone">Phone number (required)</label><input id="inquiryPhone" name="phone" type="tel" required maxlength="30" autocomplete="tel" placeholder="+254 7xx xxx xxx"></div><div class="formrow"><label for="inquiryMessage">Message</label><textarea id="inquiryMessage" name="message" required maxlength="2000">Hello, I’m interested in this property. Please share more details.</textarea></div><label class="honeypot" aria-hidden="true">Leave this field empty<input name="website" tabindex="-1" autocomplete="off"></label><button class="btn primary full" type="submit">Send inquiry</button></form></section>`;
  document.body.appendChild(backdrop);
  const close = () => backdrop.remove();
  $('.modal-x', backdrop).addEventListener('click', close);
  backdrop.addEventListener('click', (event) => { if (event.target===backdrop) close(); });
  $('#inquiryForm', backdrop).addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('button[type="submit"]', event.currentTarget);
    button.disabled = true; button.textContent='Sending…';
    const form = new FormData(event.currentTarget);
    try {
      await api('/api/inquiries', {method:'POST',body:JSON.stringify({listingId:property.id,name:form.get('name'),email:form.get('email'),phone:form.get('phone'),message:form.get('message'),website:form.get('website')})});
      close(); toast('Inquiry received. The TAFTAF team will be in touch.');
    } catch (error) { toast(error.message); button.disabled=false; button.textContent='Send inquiry'; }
  });
}

function openContactForm(){
  if($('#contactDialog'))return;
  const submissionId=crypto.randomUUID();
  const dialog=document.createElement('dialog');
  dialog.id='contactDialog';
  dialog.className='modal contact-dialog';
  dialog.setAttribute('aria-labelledby','contactTitle');
  dialog.innerHTML=`<button class="modal-x" type="button" aria-label="Close contact form">×</button>
    <h2 id="contactTitle">Contact TAFTAF</h2><p>Tell us how we can help. Include the email address where we can reply.</p>
    <form id="contactForm" method="post">
      <div class="contact-fields">
        <div class="formrow"><label for="contactName">Your name</label><input id="contactName" name="name" autocomplete="name" required minlength="2" maxlength="100" autofocus></div>
        <div class="formrow"><label for="contactEmail">Email address</label><input id="contactEmail" name="email" type="email" autocomplete="email" required maxlength="254"></div>
        <div class="formrow contact-wide"><label for="contactSubject">Subject</label><input id="contactSubject" name="subject" required minlength="3" maxlength="120"></div>
        <div class="formrow contact-wide"><label for="contactMessage">Message</label><textarea id="contactMessage" name="message" required minlength="5" maxlength="3000" rows="5"></textarea></div>
      </div>
      <label class="honeypot" aria-hidden="true">Leave this field empty<input name="website" tabindex="-1" autocomplete="off"></label>
      <p class="contact-form-status" role="status"></p>
      <button class="btn primary full" type="submit">Send message</button>
    </form>`;
  document.body.append(dialog);
  const close=()=>dialog.close();
  $('.modal-x',dialog).addEventListener('click',close);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.showModal();

  const form=$('#contactForm',dialog),submit=$('button[type="submit"]',form),status=$('[role="status"]',form);
  form.addEventListener('submit',async(event)=>{
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(form));
    submit.disabled=true;
    submit.textContent='Sending…';
    status.textContent='';
    try{
      await api('/api/contact',{method:'POST',body:JSON.stringify({...fields,submissionId})});
      if(!dialog.open)return;
      dialog.innerHTML='<h2 id="contactTitle">Message received</h2><p role="status">Your message was submitted to TAFTAF.</p><button class="btn primary full" type="button">Close</button>';
      const done=$('button',dialog);
      done.addEventListener('click',close);
      done.focus();
    }catch(error){
      status.textContent=error.message;
      submit.disabled=false;
      submit.textContent='Send message';
    }
  });
}
const chartLine = (points) => {
  const values = points.map((point)=>Number(point.views)||0), max=Math.max(1,...values), width=640, height=190, pad=12;
  const coords=values.map((value,index)=>`${pad+index*(width-2*pad)/Math.max(1,values.length-1)},${height-pad-(value/max)*(height-2*pad)}`);
  const polygon=`${pad},${height-pad} ${coords.join(' ')} ${width-pad},${height-pad}`;
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily property views over the last two weeks"><defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--brand-red)" stop-opacity=".22"/><stop offset="1" stop-color="var(--brand-red)" stop-opacity="0"/></linearGradient></defs><path d="M ${polygon} Z" fill="url(#chartFill)"/><polyline points="${coords.join(' ')}" fill="none" stroke="var(--brand-red)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${coords.map((point)=>`<circle cx="${point.split(',')[0]}" cy="${point.split(',')[1]}" r="3.5" fill="#fff" stroke="var(--brand-red)" stroke-width="2"/>`).join('')}</svg><div class="chart-labels">${points.map((point)=>`<span>${escapeHtml(point.dayLabel)}</span>`).join('')}</div>`;
};
function credentialFields(passwordLabel) {
  return `<label for="adminName">Full name</label><input id="adminName" name="name" autocomplete="section-newadmin name" minlength="2" maxlength="100" required>
    <label for="adminUsername">Username</label><input id="adminUsername" name="username" autocomplete="section-newadmin username" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{2,39}" minlength="3" maxlength="40" autocapitalize="none" spellcheck="false" required>
    <label for="adminEmail">Company email address</label><div class="company-email-field"><input id="adminEmail" name="emailHandle" placeholder="e.g. jane.doe" maxlength="64" pattern="[A-Za-z0-9]+(?:[._\\-][A-Za-z0-9]+)*" autocapitalize="none" spellcheck="false" aria-describedby="companyEmailDomain" required><span id="companyEmailDomain">@taftaf.co.ke</span></div>
    <label for="adminPassword">${passwordLabel}</label><input id="adminPassword" name="password" type="password" autocomplete="section-newadmin new-password" minlength="15" maxlength="128" required>`;
}

function contactFields(email='',phone='',required=false){
  return `<label for="listingContactEmail">Public contact email</label><input id="listingContactEmail" name="contactEmail" type="email" maxlength="254" value="${escapeHtml(email)}" ${required?'required':'placeholder="Defaults to the account email"'}>
    <label for="listingContactPhone">Public phone or WhatsApp (optional)</label><input id="listingContactPhone" name="contactPhone" type="tel" maxlength="30" placeholder="+254 712 345 678" value="${escapeHtml(phone||'')}">`;
}

function adminGate(action='login') {
  const isSuper=adminRole==='super_admin';
  const titles={setup:'Set up your Super Admin account',login:isSuper?'Super Admin sign-in':'Admin sign-in',password:'Choose a new password'};
  const submitLabels={setup:'Create Super Admin account',login:'Sign in',password:'Save password'};
  let fields;
  if(action==='setup'){
    fields=`<p>Enter your one-time setup code and choose your TAFTAF credentials.</p><label for="setupCode">Setup code</label><input id="setupCode" name="code" type="password" autocomplete="off" minlength="64" maxlength="64" required>${credentialFields('Password')}`;
  }else if(action==='password'){
    fields='<p>Replace your temporary password to unlock the dashboard.</p><label for="adminPassword">New password</label><input id="adminPassword" name="password" type="password" autocomplete="new-password" minlength="15" maxlength="128" required>';
  }else{
    fields='<label for="adminUsername">Username</label><input id="adminUsername" name="username" autocomplete="username" maxlength="40" autocapitalize="none" spellcheck="false" required><label for="adminPassword">Password</label><input id="adminPassword" name="password" type="password" autocomplete="current-password" maxlength="128" required>';
  }
  if(action!=='login')fields+='<label for="confirmAdminPassword">Confirm password</label><input id="confirmAdminPassword" name="confirmPassword" type="password" autocomplete="new-password" minlength="15" maxlength="128" required><p class="upload-help">Use at least 15 characters.</p>';
  return `${header()}<main class="admin-gate"><div class="gate-card">
    <div class="gate-icon"><img src="__TAFTAF_LOGO_DATA__" alt=""></div><h1>${titles[action]}</h1>
    <form id="adminAuthForm" class="formrow admin-credential-form" method="post" data-action="${action}">${fields}
      <p class="admin-form-status" role="status"></p><button class="btn primary full" type="submit">${submitLabels[action]}</button>
    </form>
    ${action==='password'?'<button type="button" class="btn outline admin-signout" data-admin-logout>Sign out</button>':''}
    <a class="gate-home" href="/" data-go="/">Return to marketplace</a></div></main>`;
}

function adminDenied() {
  return `${header()}<main class="admin-gate"><div class="gate-card"><h1>Access restricted</h1><p>Sign in with the TAFTAF account for this dashboard.</p><button class="btn outline" type="button" data-admin-logout>Switch accounts</button><a class="gate-home" href="/" data-go="/">Return to marketplace</a></div></main>`;
}
function statCard(label, value, meta, icon, tone='') {
  return `<article class="metric-card ${tone}"><div class="metric-top"><span>${escapeHtml(label)}</span><span class="metric-icon">${icon}</span></div><strong>${escapeHtml(value)}</strong><small>${escapeHtml(meta)}</small></article>`;
}
const nairobiClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',hour:'numeric',hourCycle:'h23'});
function greetingInNairobi(now=new Date()){
  const hour=Number(nairobiClock.format(now));
  return hour<12?'Good morning':hour<18?'Good afternoon':'Good evening';
}

function adminDashboard(data) {
  const {overview,inquiries}=data;
  const counts=overview.metrics;
  const active=counts.activeListings;
  const top=overview.topListings.slice(0,5);
  const latest=inquiries.slice(0,5);
  const signOut='<button class="btn outline small" type="button" data-admin-logout>Sign out</button>';
  return `${header()}<main class="admin-shell"><aside class="admin-rail"><div class="rail-brand">${logo()}<span>ADMIN</span></div><div class="rail-label">WORKSPACE</div><a class="rail-link active" href="${adminPath()}" data-go="${adminPath()}"><span>◫</span> Overview</a><a class="rail-link" href="${adminPath('listings')}" data-go="${adminPath('listings')}"><span>⌂</span> Listings <b data-live-region="listing-count">${counts.totalListings}</b></a><a class="rail-link" href="${adminPath('inquiries')}" data-go="${adminPath('inquiries')}"><span>✉</span> Inquiries <b class="rail-count" data-live-region="inquiry-count">${counts.newInquiries}</b></a>${state.session.role==='super_admin'?`<a class="rail-link" href="${adminPath('accounts')}" data-go="${adminPath('accounts')}">Manage admins</a>`:''}<a class="rail-link" href="${adminPath('contact')}" data-go="${adminPath('contact')}">Listing contacts</a><div class="rail-bottom"><div class="admin-avatar">${escapeHtml((state.session.name||state.session.email||'A').slice(0,1).toUpperCase())}</div><div><strong>${escapeHtml(state.session.name||'TAFTAF Admin')}</strong><small>${state.session.role==='super_admin'?'Super Admin':'Administrator'}</small></div>${signOut}</div></aside><section class="admin-main"><div class="admin-topline"><div class="admin-breadcrumb">TAFTAF <span>/</span> Admin dashboard</div><div class="admin-live-actions"><a class="browse-link" href="/properties" data-go="/properties">Browse marketplace</a><button class="alert-toggle" id="enableNotifications" type="button">Enable alerts</button><div class="live-pill"><i></i> Live · 10 sec</div></div></div><div class="admin-heading"><div><div class="kicker">Your marketplace at a glance</div><h1 data-live-region="greeting">${greetingInNairobi()}, ${escapeHtml((state.session.name||'Admin').split(/\s+/)[0])}.</h1><p>${state.session.role==='super_admin'?'Marketplace activity across all listings.':'Activity for the properties you manage.'}</p></div><button class="btn primary" id="newListing">＋ Add property</button></div><div class="metrics-grid" data-live-region="metric-cards">${statCard('Active listings',String(active),`${counts.totalListings} total in inventory`,'⌂')}${statCard('New inquiries',String(counts.newInquiries),`${counts.inquiries30d} received in 30 days`,'✉','metric-rose')}${statCard('Property views',Number(counts.views30d).toLocaleString('en-KE'),'Last 30 days','◉','metric-blue')}${statCard('Conversion rate',`${counts.conversionRate}%`,'Inquiries from detail views','↗','metric-gold')}</div><div class="admin-panels"><section class="panel trend-panel"><div class="panel-head"><div><div class="kicker">Performance</div><h2>Property views</h2></div><span class="period-chip">Last 14 days</span></div><div class="trend-total" data-live-region="trend-total">${Number(counts.views30d).toLocaleString('en-KE')} <span>views in the last 30 days</span></div><div class="trend-chart" data-live-region="daily-views">${chartLine(overview.dailyViews)}</div></section><section class="panel source-panel"><div class="panel-head"><div><div class="kicker">Inventory mix</div><h2>By category</h2></div></div><div class="mix-list" data-live-region="inventory-mix">${overview.categories.length?overview.categories.map((item)=>`<div class="mix-row"><div class="mix-caption"><span>${escapeHtml(categoryLabel(item.category))}</span><b>${item.count}</b></div><div class="mix-track"><i style="width:${Math.max(4,Math.min(100,Math.round(item.count/Math.max(1,counts.totalListings)*100)))}%"></i></div></div>`).join(''):emptyState('No listings yet','Add your first property to start tracking performance.')}</div></section></div><div class="admin-panels lower-panels"><section class="panel table-panel" id="inventory"><div class="panel-head"><div><div class="kicker">Property management</div><h2>Listing inventory</h2></div><button class="btn outline small" id="manageListings">Manage listings</button></div><div data-live-region="inventory-preview">${top.length?`<div class="admin-table"><div class="admin-table-row table-head"><span>PROPERTY</span><span>STATUS</span><span>VIEWS</span><span>INQUIRIES</span><span>PHOTOS</span><span>PRICE</span></div>${top.map((item)=>`<div class="admin-table-row dashboard-listing-row"><span class="listing-cell"><img src="${escapeHtml(item.img||'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1100&q=85')}" alt=""><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(propertyLocation(item))}</small></span></span><span><i class="status-pill ${escapeHtml(item.status)}">${escapeHtml(item.status)}</i></span><span>${Number(item.views||0).toLocaleString('en-KE')}</span><span>${Number(item.inquiryCount||0)}</span><span>${Number(item.imageCount||0)}</span><span>${money(item.price)}</span></div>`).join('')}</div>`:emptyState('Your inventory is ready','Add a property to publish it to the marketplace.')}</div></section><section class="panel inquiry-panel" id="inquiries"><div class="panel-head"><div><div class="kicker">Customer activity</div><h2>Latest inquiries</h2></div><button class="btn outline small" id="manageInquiries">View all</button></div><div data-live-region="inquiry-preview">${latest.length?`<div class="inquiry-list">${latest.map((item)=>`<article class="inquiry-item"><div class="inquiry-dot">${escapeHtml(item.name.slice(0,1).toUpperCase())}</div><div class="inquiry-copy"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.listingTitle||'Property inquiry')}</span><small>${escapeHtml(new Date(item.createdAt).toLocaleDateString('en-KE',{day:'numeric',month:'short'}))} · ${escapeHtml(item.status)}</small></div><a class="reply-link" href="${replyHref(item)}" aria-label="Reply to ${escapeHtml(item.name)}">Reply</a></article>`).join('')}</div>`:emptyState('No inquiries yet','Customer messages will appear here.')}</div></section></div><div class="admin-footer-note">Dashboard refreshes automatically every 10 seconds while this tab is open.</div></section></main>`;
}
function listingForm(listing = null) {
  const p=listing||{};
  const photos=(p.images||[]).map((image)=>`<figure class="upload-thumb" data-image-card="${escapeHtml(image.id)}"><img src="${escapeHtml(image.url)}" alt="Property photo"><button type="button" data-remove-image="${escapeHtml(image.id)}" aria-label="Remove image">×</button></figure>`).join('');
  const category=p.category||'apartment',selected=p.amenities||[];
  const rooms=roomsApplyTo.has(category);
  return `<div class="modal-backdrop"><section class="modal listing-modal" role="dialog" aria-modal="true" aria-labelledby="listingTitle"><button class="modal-x" type="button" aria-label="Close">×</button><div class="eyebrow" style="color:var(--brand-red)">Admin listing tools</div><h2 id="listingTitle">${p.id?'Edit property':'Add a property'}</h2><p>Manage property information and publishing.</p><form id="listingForm" data-id="${escapeHtml(p.id||'')}" data-img="${escapeHtml(p.img||'')}"><div class="form-grid"><div class="formrow span2"><label for="listingName">Property title</label><input id="listingName" name="title" required maxlength="160" value="${escapeHtml(p.title||'')}" placeholder="e.g. 3-Bedroom Apartment in Kilimani"></div><div class="formrow"><label for="listingType">Purpose</label><select id="listingType" name="type"><option value="sale" ${p.type==='sale'?'selected':''}>For sale</option><option value="rent" ${p.type==='rent'?'selected':''}>For rent</option><option value="short_stay" ${p.type==='short_stay'?'selected':''}>Short stay</option></select></div><div class="formrow"><label for="listingCategory">Category</label><select id="listingCategory" name="category">${Object.entries({apartment:'Apartment',house:'House',villa:'Villa',airbnb:'Airbnb',land:'Land',plot:'Plot',commercial:'Commercial',office:'Office'}).map(([value,label])=>`<option value="${value}" ${category===value?'selected':''}>${label}</option>`).join('')}</select></div><div class="formrow"><label for="listingPrice">Price (KES)</label><input id="listingPrice" name="price" required type="number" min="1" max="100000000000" value="${escapeHtml(p.price||'')}"></div><div class="formrow"><label for="listingPeriod">Billing period</label><select id="listingPeriod" name="period"><option value="" ${!p.period?'selected':''}>One-time / sale</option><option value="month" ${p.period==='month'?'selected':''}>Per month</option><option value="night" ${p.period==='night'?'selected':''}>Per night</option></select></div><div class="formrow"><label for="listingPlace">Area / neighbourhood</label><input id="listingPlace" name="place" required maxlength="100" value="${escapeHtml(p.place||'')}"></div><div class="formrow"><label for="listingCounty">County</label><select id="listingCounty" name="county" required>${countyOptions(p.county,'Select a county')}</select></div><div class="formrow"><label for="listingCity">Town or city (optional)</label><input id="listingCity" name="city" maxlength="100" value="${escapeHtml(p.city===p.county?'':p.city||'')}"></div><div class="room-fields" data-room-fields ${rooms?'':'hidden'}><div class="formrow"><label for="listingBeds">Bedrooms</label><input id="listingBeds" name="beds" type="number" min="0" max="100" value="${escapeHtml(p.beds||0)}"></div><div class="formrow"><label for="listingBaths">Bathrooms</label><input id="listingBaths" name="baths" type="number" min="0" max="100" value="${escapeHtml(p.baths||0)}"></div></div><div class="formrow"><label for="listingSize">Size</label><input id="listingSize" name="size" maxlength="60" value="${escapeHtml(p.size||'')}" placeholder="e.g. 120 m²"></div><div class="formrow"><label for="listingStatus">Visibility</label><select id="listingStatus" name="status"><option value="active" ${p.status==='active'?'selected':''}>Published</option><option value="draft" ${p.status==='draft'?'selected':''}>Draft</option><option value="archived" ${p.status==='archived'?'selected':''}>Archived</option></select></div><div class="formrow span2"><label for="listingImages">Property photos</label><input id="listingImages" name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple><small class="upload-help">JPEG, PNG or WebP · up to 8 images · 8 MB per image</small><div class="upload-grid" id="imagePreviewGrid">${photos}</div></div><div class="formrow span2"><label for="listingDesc">Description</label><textarea id="listingDesc" name="desc" required maxlength="5000" placeholder="Describe the property and what makes it special">${escapeHtml(p.desc||'')}</textarea></div><div class="formrow span2"><label>Amenities</label><div id="amenityPicker">${amenityDropdown(category,selected)}</div><small class="upload-help">Options match the property category. Add a custom amenity if you need one not listed.</small></div><label class="feature-toggle"><input name="featured" type="checkbox" ${p.featured?'checked':''}> Feature this property on the homepage</label></div><div class="modal-actions"><button class="btn outline" type="button" id="cancelListing">Cancel</button><button class="btn primary" type="submit">${p.id?'Save changes':'Publish property'}</button></div></form></section></div>`;
}
function adminInventory(listings) {
  return `${header()}<main class="admin-screen"><div class="admin-screen-head"><div><div class="kicker">ADMIN WORKSPACE / LISTINGS</div><h1>Property inventory</h1><p>Review listing performance and manage every property in the marketplace.</p></div><button class="btn primary" id="newListing">＋ Add property</button></div><section class="panel"><div class="admin-table inventory-table" data-live-region="inventory"><div class="admin-table-row table-head"><span>PROPERTY</span><span>STATUS</span><span>VIEWS</span><span>INQUIRIES</span><span>PHOTOS</span><span>PRICE</span><span>ACTIONS</span></div>${listings.length?listings.map((item)=>`<div class="admin-table-row"><span class="listing-cell"><img src="${escapeHtml(item.img||'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1100&q=85')}" alt=""><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(propertyLocation(item))}</small></span></span><span><i class="status-pill ${escapeHtml(item.status)}">${escapeHtml(item.status)}</i></span><span>${Number(item.views||0).toLocaleString('en-KE')}</span><span>${Number(item.inquiryCount||0)}</span><span>${Number(item.imageCount||0)}</span><span>${money(item.price)}</span><span class="inventory-actions"><button class="text-action" data-details="${escapeHtml(item.id)}">Details</button><button class="text-action" data-edit="${escapeHtml(item.id)}">Edit</button>${item.status!=='archived'?`<button class="text-action danger" data-archive="${escapeHtml(item.id)}">Archive</button>`:''}</span></div>`).join(''):'<div class="empty">No listings yet. Add the first property to begin.</div>'}</div><a class="back-link" href="${adminPath()}" data-go="${adminPath()}">← Back to dashboard</a></section></main>`;
}
function replyHref(item) {
  const subject=encodeURIComponent(`Re: ${item.listingTitle||'TAFTAF property inquiry'}`);
  const body=encodeURIComponent(`Hello ${item.name},\n\nThank you for your inquiry about ${item.listingTitle||'a TAFTAF property'}.\n\n${item.message}\n\nRegards,\nTAFTAF Commercial Agency`);
  return `mailto:${encodeURIComponent(item.email)}?subject=${subject}&body=${body}`;
}
function contactInbox(inbox){
  const labels={dashboard:'Dashboard only',pending:'Email queued',accepted:'Email accepted',failed:'Email unavailable'};
  return `<section class="panel contact-inbox"><div class="panel-head"><div><h2>Website contact messages</h2>${inbox.emailEnabled?'':'<p>Messages are saved here. Email delivery is awaiting setup.</p>'}</div></div>
    <div class="inquiry-list full-inquiries" data-live-region="contact-messages">${inbox.messages.length?inbox.messages.map(item=>{
      const reply=`mailto:${encodeURIComponent(item.email).replace('%40','@')}?subject=${encodeURIComponent(`Re: ${item.subject}`)}`;
      return `<article class="inquiry-record"><div class="inquiry-dot">${escapeHtml(item.name.slice(0,1).toUpperCase())}</div>
        <div class="inquiry-copy"><strong>${escapeHtml(item.subject)}</strong><span>${escapeHtml(item.name)} · ${escapeHtml(item.email)}</span><small>${escapeHtml(formatAuditDate(item.createdAt))} · ${escapeHtml(labels[item.emailStatus]||'')}</small><p>${escapeHtml(item.message)}</p></div>
        <div class="inquiry-actions"><a class="btn outline small" href="${reply}">Reply by email</a></div></article>`;
    }).join(''):emptyState('No contact messages yet','Messages sent using Contact TAFTAF will appear here.')}</div></section>`;
}

function adminInquiries(inquiries,inbox=null) {
  return `${header()}<main class="admin-screen"><div class="admin-screen-head"><div><div class="kicker">ADMIN WORKSPACE / CUSTOMER ACTIVITY</div><h1>Customer inquiries</h1><p>New messages refresh automatically. Reply to customers using your email app.</p></div><span class="live-pill"><i></i> Live · 10 sec</span></div><section class="panel full-inquiries-panel"><div class="inquiry-list full-inquiries" data-live-region="inquiries">${inquiries.length?inquiries.map((item)=>`<article class="inquiry-record"><div class="inquiry-dot">${escapeHtml(item.name.slice(0,1).toUpperCase())}</div><div class="inquiry-copy"><strong><span class="inquiry-name">${escapeHtml(item.name)}</span><i class="status-pill ${escapeHtml(item.status)}">${escapeHtml(item.status)}</i></strong><span>${escapeHtml(item.listingTitle||'Property inquiry')}</span><small>${escapeHtml(item.email)} · ${escapeHtml(item.phone)} · ${escapeHtml(new Date(item.createdAt).toLocaleString('en-KE'))}</small><p>${escapeHtml(item.message)}</p></div><div class="inquiry-actions"><a class="btn outline small" href="${replyHref(item)}">Reply by email</a><a class="btn outline small" href="tel:${encodeURIComponent(item.phone)}">Call</a><button class="btn primary small inquiry-status-action" data-inquiry-status="${escapeHtml(item.id)}" data-next-status="${item.status==='resolved'?'new':'resolved'}">${item.status==='resolved'?'Reopen':'Mark resolved'}</button></div></article>`).join(''):emptyState('No inquiries yet','Customer inquiries will appear here.')}</div><a class="back-link" href="${adminPath()}" data-go="${adminPath()}">← Back to dashboard</a></section>${inbox?contactInbox(inbox):''}</main>`;
}
function bindCommon() {
  $('#contactTaftaf')?.addEventListener('click',openContactForm);
  document.querySelectorAll('[data-go]').forEach((link)=>link.addEventListener('click',(event)=>{event.preventDefault();go(link.getAttribute('data-go'));}));
  $('#menuToggle')?.addEventListener('click',()=>$('#mobileNav').classList.toggle('open'));
  document.querySelectorAll('[data-retry]').forEach((button)=>button.addEventListener('click',()=>location.reload()));
  document.querySelectorAll('[data-gallery-image]').forEach((button)=>button.addEventListener('click',()=>{
    const image=$('#galleryMain');if(image)image.src=button.dataset.galleryImage;
    document.querySelectorAll('[data-gallery-image]').forEach((item)=>item.classList.toggle('active',item===button));
  }));
  $('#homeTabs')?.querySelectorAll('[data-type]').forEach((button)=>button.addEventListener('click',()=>{$('#homeTabs').querySelectorAll('.tab').forEach((tab)=>tab.classList.toggle('active',tab===button));$('#homeSearch').dataset.type=button.dataset.type;}));
  $('#homeSearch')?.addEventListener('submit',(event)=>{event.preventDefault();const form=new FormData(event.currentTarget),params=new URLSearchParams();for(const key of ['q','category','county'])if(form.get(key))params.set(key,form.get(key));if(event.currentTarget.dataset.type)params.set('type',event.currentTarget.dataset.type);go(`/properties${params.size?`?${params}`:''}`);});
  $('#filterForm')?.addEventListener('submit',(event)=>{event.preventDefault();const params=new URLSearchParams(new FormData(event.currentTarget));go(`/properties${params.size?`?${params}`:''}`);});
  document.querySelectorAll('[data-inquiry]').forEach((button)=>button.addEventListener('click',()=>{const property=state.listings.find((item)=>item.id===button.dataset.inquiry);if(property)inquiryDialog(property);}));
}
function listingDetailModal(listing) {
  const date=(value)=>value?new Date(value).toLocaleString('en-KE',{dateStyle:'medium',timeStyle:'short'}):'—';
  const photos=(listing.images||[]).map((image)=>`<img src="${escapeHtml(image.url)}" alt="Property photo">`).join('');
  return `<div class="modal-backdrop"><section class="modal detail-modal" role="dialog" aria-modal="true" aria-labelledby="listingDetailTitle"><button class="modal-x" type="button" aria-label="Close">×</button><div class="eyebrow" style="color:var(--brand-red)">LISTING BREAKDOWN</div><h2 id="listingDetailTitle">${escapeHtml(listing.title)}</h2><p>${escapeHtml(propertyLocation(listing))} · ${escapeHtml(categoryLabel(listing.category))}</p><div class="detail-metrics"><div><strong>${Number(listing.views||0).toLocaleString('en-KE')}</strong><span>All-time views</span></div><div><strong>${Number(listing.views30d||0).toLocaleString('en-KE')}</strong><span>Views in 30 days</span></div><div><strong>${Number(listing.inquiryCount||0)}</strong><span>Total inquiries</span></div><div><strong>${Number(listing.imageCount||0)}</strong><span>Photos</span></div></div><dl class="listing-facts"><div><dt>Asking price</dt><dd>${money(listing.price)}${listing.period?` / ${escapeHtml(listing.period)}`:''}</dd></div><div><dt>Purpose</dt><dd>${escapeHtml(typeLabel(listing.type))}</dd></div><div><dt>Status</dt><dd><i class="status-pill ${escapeHtml(listing.status)}">${escapeHtml(listing.status)}</i></dd></div>${roomsApplyTo.has(listing.category)?`<div><dt>Rooms</dt><dd>${Number(listing.beds||0)} beds · ${Number(listing.baths||0)} baths</dd></div>`:''}<div><dt>Size</dt><dd>${escapeHtml(listing.size||'—')}</dd></div><div><dt>Created</dt><dd>${escapeHtml(date(listing.createdAt))}</dd></div><div><dt>Last updated</dt><dd>${escapeHtml(date(listing.updatedAt))}</dd></div><div class="wide-fact"><dt>Description</dt><dd>${escapeHtml(listing.desc||'—')}</dd></div><div class="wide-fact"><dt>Amenities</dt><dd>${escapeHtml((listing.amenities||[]).join(', ')||'—')}</dd></div></dl>${photos?`<div class="detail-photo-grid">${photos}</div>`:'<p class="upload-help">No property photos have been uploaded.</p>'}<div class="modal-actions"><button class="btn outline" type="button" data-close-detail>Close</button><button class="btn primary" type="button" data-edit-detail="${escapeHtml(listing.id)}">Edit listing</button></div></section></div>`;
}
function showListingModal(listing = null) {
  document.body.insertAdjacentHTML('beforeend',listingForm(listing));
  const backdrop=$('.modal-backdrop:last-child'),form=$('#listingForm',backdrop),imageInput=$('#listingImages',backdrop),grid=$('#imagePreviewGrid',backdrop),objectUrls=[];
  const picker=$('#amenityPicker',backdrop),categoryInput=$('#listingCategory',backdrop),roomFields=$('[data-room-fields]',form),customAmenities=new Set((listing?.amenities||[]).filter((item)=>!amenitiesForCategory(categoryInput.value).includes(item)));
  const selectedAmenities=()=>[...picker.querySelectorAll('[data-amenity]:checked')].map((input)=>input.value);
  const renderAmenities=(category,selected,open=false)=>{picker.innerHTML=amenityDropdown(category,selected);const details=$('.amenity-dropdown',picker);details.open=open;syncAmenitySummary();};
  const syncAmenitySummary=()=>{const selected=selectedAmenities();$('.amenity-count',picker).textContent=`${selected.length} selected`;$('.selected-amenities',picker).innerHTML=selected.map((item)=>`<span>${escapeHtml(item)}</span>`).join('');};
  const updateRoomFields=()=>{const hasRooms=roomsApplyTo.has(categoryInput.value);roomFields.hidden=!hasRooms;if(!hasRooms){$('#listingBeds',form).value='0';$('#listingBaths',form).value='0';}};
  renderAmenities(categoryInput.value,listing?.amenities||[]);updateRoomFields();
  categoryInput.addEventListener('change',()=>{const current=selectedAmenities(),nextCategory=categoryInput.value,options=amenitiesForCategory(nextCategory),open=$('.amenity-dropdown',picker).open;updateRoomFields();renderAmenities(nextCategory,current.filter((item)=>options.includes(item)||customAmenities.has(item)),open);});
  picker.addEventListener('change',(event)=>{if(event.target.matches('[data-amenity]'))syncAmenitySummary();});
  picker.addEventListener('input',(event)=>{if(!event.target.matches('.amenity-search'))return;const query=event.target.value.trim().toLowerCase();picker.querySelectorAll('.amenity-option').forEach((option)=>{option.hidden=!option.textContent.toLowerCase().includes(query);});});
  picker.addEventListener('click',(event)=>{if(!event.target.closest('[data-add-amenity]'))return;const input=$('.amenity-custom-input',picker),value=input.value.trim();if(!value)return;const current=selectedAmenities();if(current.some((item)=>item.toLowerCase()===value.toLowerCase())){toast('That amenity is already selected.');return;}customAmenities.add(value);renderAmenities(categoryInput.value,[...current,value],true);$('.amenity-custom-input',picker).focus();});
  const close=()=>{objectUrls.forEach((url)=>URL.revokeObjectURL(url));backdrop.remove();};
  $('.modal-x',backdrop).addEventListener('click',close);
  $('#cancelListing',backdrop).addEventListener('click',close);
  backdrop.addEventListener('click',(event)=>{if(event.target===backdrop)close();});
  imageInput.addEventListener('change',()=>{
    grid.querySelectorAll('[data-selected-preview]').forEach((item)=>item.remove());
    const files=[...imageInput.files],existing=grid.querySelectorAll('[data-image-card]').length;
    if(existing+files.length>8){toast('A property can have up to 8 photos.');imageInput.value='';return;}
    for(const file of files){if(file.size>8*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)){toast('Use JPEG, PNG or WebP images up to 8 MB each.');imageInput.value='';grid.querySelectorAll('[data-selected-preview]').forEach((item)=>item.remove());return;}
      const url=URL.createObjectURL(file);objectUrls.push(url);const card=document.createElement('figure');card.className='upload-thumb selected-thumb';card.dataset.selectedPreview='true';card.innerHTML=`<img src="${url}" alt="Selected property photo"><figcaption>${escapeHtml(file.name)}</figcaption>`;grid.append(card);
    }
  });
  document.querySelectorAll('[data-remove-image]').forEach((button)=>button.addEventListener('click',async()=>{
    if(!form.dataset.id){toast('Save the property first to manage uploaded photos.');return;}
    button.disabled=true;
    try{const result=await api(`/api/admin/listings/${encodeURIComponent(form.dataset.id)}/images/${encodeURIComponent(button.dataset.removeImage)}`,{method:'DELETE'});button.closest('[data-image-card]')?.remove();if(form.dataset.img===`/media/${button.dataset.removeImage}`)form.dataset.img=result.cover||result.images[0]?.url||'';toast('Photo removed from this property.');}
    catch(error){toast(error.message);button.disabled=false;}
  }));
  form.addEventListener('submit',async(event)=>{
    event.preventDefault();const fields=new FormData(form),payload={img:form.dataset.img||''};
    for(const key of ['title','type','category','price','period','place','city','county','beds','baths','size','desc','status'])payload[key]=fields.get(key);
    if(!roomsApplyTo.has(payload.category)){payload.beds=0;payload.baths=0;}
    payload.amenities=[...new Set(fields.getAll('amenities').map((value)=>String(value).trim()).filter(Boolean))];payload.featured=fields.has('featured');
    const button=$('button[type="submit"]',form),files=[...imageInput.files];button.disabled=true;button.textContent='Saving listing…';
    let saved;
    try{
      const result=await api(form.dataset.id?`/api/admin/listings/${encodeURIComponent(form.dataset.id)}`:'/api/admin/listings',{method:form.dataset.id?'PUT':'POST',body:JSON.stringify(payload)});saved=result.listing;
      for(let index=0;index<files.length;index++){button.textContent=`Uploading photo ${index+1} of ${files.length}…`;const data=new FormData();data.append('image',files[index],files[index].name);await api(`/api/admin/listings/${encodeURIComponent(saved.id)}/images`,{method:'POST',body:data});}
      close();toast(form.dataset.id?'Listing updated':'Property published');await render();
    }catch(error){
      if(saved){close();toast(`Listing saved, but a photo upload failed: ${error.message}`);await render();}
      else{toast(error.message);button.disabled=false;button.textContent=form.dataset.id?'Save changes':'Publish property';}
    }
  });
}
async function loadAdminData(path) {
  const showContactInbox=path===adminPath('inquiries')&&state.session.role==='super_admin';
  const [overview,listings,inquiries,contact]=await Promise.all([
    api('/api/admin/overview'),
    path===adminPath('inquiries')?{listings:[]}:api('/api/admin/listings'),
    path===adminPath('listings')?{inquiries:[]}:api('/api/admin/inquiries'),
    showContactInbox?api('/api/admin/contact-messages'):null
  ]);
  return {overview,listings:listings.listings,inquiries:inquiries.inquiries,contact};
}

function adminView(path,data){
  if(path===adminPath('listings'))return adminInventory(data.listings);
  if(path===adminPath('inquiries'))return adminInquiries(data.inquiries,data.contact);
  return adminDashboard(data);
}
function adminAccounts(admins,entry) {
  const entryUrl=entry?new URL(entry,location.origin).href:'';
  return `${header()}<main class="admin-screen">
    <div class="admin-screen-head"><div><h1>Manage admins</h1><p>Super admin · ${escapeHtml(state.session.email)}</p></div><a class="btn outline" href="${adminRoot}" data-go="${adminRoot}">Back to dashboard</a></div>
    <div class="admin-panels">
      <section class="panel">
        <h2>Add an admin</h2>
        <form id="adminAccountForm" class="formrow admin-credential-form" method="post">
          ${credentialFields('Temporary password')}
          <p class="upload-help">Use at least 15 characters. The admin will choose a new password after their first sign-in.</p>
          ${contactFields()}
          <p class="admin-form-status" role="status"></p>
          <button class="btn primary" type="submit">Create admin account</button>
        </form>
      </section>
      <section class="panel">
        <h2>Regular admin sign-in</h2>
        <p>Share this link and the username privately. Send the temporary password separately.</p>
        ${entryUrl?`<div class="formrow"><label for="adminEntryLink">Private sign-in URL</label><input id="adminEntryLink" type="url" value="${escapeHtml(entryUrl)}" readonly></div>`:'<p>The regular admin sign-in URL is unavailable.</p>'}
      </section>
    </div>
    <section class="panel"><h2>Admin accounts and performance</h2>
      ${admins.length?`<ul id="adminRoster" class="admin-account-list">${admins.map(adminAccountRow).join('')}</ul>`:'<p>No regular admins yet.</p>'}
    </section>
  </main>`;
}

const accountStatusLabels={active:'Active',suspended:'Suspended',revoked:'Access revoked',deleted:'Deleted'};

function adminAccountRow(admin){
  const {id,name,username,email,status,listings,activeListings,views30d,inquiries30d,lastSignIn}=admin;
  const button=(action,label,danger=false)=>`<button class="btn outline small${danger?' danger':''}" type="button" data-admin-action="${action}">${label}</button>`;
  const controls=status==='deleted'?'':[
    status==='active'?button('suspended','Suspend'):button('active','Restore access'),
    status!=='revoked'?button('revoked','Revoke access'):'',
    button('password','Reset password'),button('deleted','Delete account',true)
  ].join('');
  const label=status==='deleted'?`${name} (${id.slice(-8)})`:name;
  const signedIn=lastSignIn?new Date(lastSignIn*1000).toLocaleString('en-KE',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}):'No sign-in recorded';
  return `<li data-admin-id="${escapeHtml(id)}" data-admin-name="${escapeHtml(label)}" data-admin-status="${escapeHtml(status)}">
    <div class="account-row-head"><div><strong>${escapeHtml(label)}</strong>${status==='deleted'?'':`<span>${escapeHtml(username)} · ${escapeHtml(email)}</span>`}</div><span class="account-state">${accountStatusLabels[status]}</span></div>
    <p class="account-metrics">${Number(activeListings)} active of ${Number(listings)} listings · ${Number(views30d)} views and ${Number(inquiries30d)} inquiries in 30 days</p>
    <p class="account-meta">${lastSignIn?'Last sign-in '+escapeHtml(signedIn):signedIn}</p>
    <div class="account-actions">${button('performance','View performance')}${button('activity','Activity log')}${controls}</div>
  </li>`;
}

function adminContactPage(contact){
  return `${header()}<main class="admin-screen"><div class="admin-screen-head"><div><h1>Listing contacts</h1><p>Clients see these details on properties you add.</p></div><a class="btn outline" href="${adminRoot}" data-go="${adminRoot}">Back to dashboard</a></div>
    <section class="panel"><form id="adminContactForm" class="formrow admin-credential-form" method="post">
      <p>Listed by ${escapeHtml(contact.name)}</p>${contactFields(contact.email,contact.phone,true)}
      <p class="admin-form-status" role="status"></p><button class="btn primary" type="submit">Save listing contacts</button>
    </form></section></main>`;
}

function adminDialog(title){
  const dialog=document.createElement('dialog');
  dialog.className='modal admin-action-dialog';
  dialog.dataset.adminDialog='';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML=`<form method="dialog"><button class="modal-x" aria-label="Close">×</button></form><h2>${escapeHtml(title)}</h2><div data-dialog-content></div>`;
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
  return $('[data-dialog-content]',dialog);
}

const activityLabels={
  'account.created':'Created account','account.suspended':'Suspended account','account.revoked':'Revoked access','account.restored':'Restored access',
  'account.password_reset':'Reset password','account.deleted':'Deleted account','auth.signed_in':'Signed in','auth.signed_out':'Signed out',
  'auth.password_changed':'Changed temporary password','profile.contact_updated':'Updated public contacts','listing.created':'Added listing',
  'listing.updated':'Edited listing','listing.archived':'Archived listing','image.uploaded':'Uploaded property photo','image.deleted':'Removed property photo',
  'inquiry.resolved':'Resolved inquiry','inquiry.new':'Reopened inquiry'
};

function formatAuditDate(value){
  const date=new Date(value.replace(' ','T')+'Z');
  return date.toLocaleString('en-KE',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'});
}

async function showAdminReport(endpoint,name,section){
  const isActivity=section==='activity';
  const content=adminDialog(`${name} · ${isActivity?'Activity log':'Performance'}`);
  content.textContent='Loading…';
  try{
    const report=await api(`${endpoint}/${section}`);
    if(isActivity){
      content.innerHTML=report.activities.length?`<p>Latest 100 recorded actions</p><ul class="admin-account-list">${report.activities.map(event=>
        `<li><strong>${escapeHtml(activityLabels[event.action]||event.action)}${event.listingTitle?` · ${escapeHtml(event.listingTitle)}`:''}</strong><span>${escapeHtml(formatAuditDate(event.createdAt))} · ${event.performedByAdmin?'Admin':'Super Admin'}</span></li>`).join('')}</ul>`:'<p>No activity recorded for this account.</p>';
      return;
    }
    const {metrics,dailyViews}=report;
    content.innerHTML=`<dl class="listing-facts"><div><dt>Active listings</dt><dd>${Number(metrics.activeListings)} of ${Number(metrics.totalListings)}</dd></div><div><dt>Views in 30 days</dt><dd>${Number(metrics.views30d)}</dd></div><div><dt>Inquiries in 30 days</dt><dd>${Number(metrics.inquiries30d)}</dd></div><div><dt>Conversion rate</dt><dd>${Number(metrics.conversionRate)}%</dd></div></dl><div class="trend-chart">${chartLine(dailyViews)}</div>`;
  }catch(error){content.textContent=error.message;}
}

async function processAdminAction(button){
  const {adminId:id,adminName:name,adminStatus:status}=button.closest('[data-admin-id]').dataset;
  const endpoint=`/api/admin/accounts/${encodeURIComponent(id)}`,action=button.dataset.adminAction;
  if(['performance','activity'].includes(action))return showAdminReport(endpoint,name,action);
  const prompts={active:`Restore dashboard access for ${name}?`,suspended:`Suspend ${name} and end their current sessions?`,revoked:`Revoke dashboard access for ${name} and end their current sessions?`,password:`Reset the password for ${name} and end their current sessions?`,deleted:`Delete ${name}'s account? Their listings and activity history will remain.`};
  if(!confirm(prompts[action]))return;
  const options=action==='deleted'?{method:'DELETE'}:action==='password'?{method:'POST'}:{method:'PATCH',body:JSON.stringify({status:action})};
  button.disabled=true;
  try{
    const result=await api(`${endpoint}${action==='password'?'/password':''}`,options);
    if(location.pathname!==adminPath('accounts'))return;
    await render();
    if(result.temporaryPassword){
      const content=adminDialog(`Temporary password for ${name}`);
      content.innerHTML=`<p>Copy this password now and share it privately. The admin must change it at their next sign-in.${status==='active'?'':' Restore their access before they can sign in.'}</p><div class="formrow"><label for="resetTemporaryPassword">Temporary password</label><input id="resetTemporaryPassword" value="${escapeHtml(result.temporaryPassword)}" readonly></div>`;
      const password=$('#resetTemporaryPassword',content);
      password.focus();password.select();
    }else toast(action==='deleted'?'Admin account deleted.':`Admin status updated. ${accountStatusLabels[action]}`);
  }catch(error){toast(error.message);}
  finally{button.disabled=false;}
}

function bindAdminAccounts() {
  $('#adminRoster')?.addEventListener('click',(event)=>{
    const button=event.target.closest('[data-admin-action]');
    if(button)processAdminAction(button);
  });
  const form=$('#adminAccountForm');
  if(!form)return;
  $('#adminEntryLink')?.addEventListener('focus',(event)=>event.currentTarget.select());
  form.addEventListener('submit',async(event)=>{
    event.preventDefault();
    const button=$('button[type="submit"]',form),status=$('.admin-form-status',form);
    const credentials=Object.fromEntries(new FormData(form));
    button.disabled=true;
    status.textContent='';
    try{
      await api('/api/admin/accounts',{method:'POST',body:JSON.stringify(credentials)});
      toast('Admin account created. Share the sign-in details privately.');
      if(location.pathname===adminPath('accounts'))await render();
    }catch(error){
      status.textContent=error.message;
    }finally{
      button.disabled=false;
    }
  });
}
function bindAdminContact(){
  $('#adminContactForm')?.addEventListener('submit',async(event)=>{
    event.preventDefault();
    const form=event.currentTarget,button=$('button[type="submit"]',form),status=$('.admin-form-status',form);
    button.disabled=true;status.textContent='';
    try{
      await api('/api/admin/contact',{method:'PUT',body:JSON.stringify(Object.fromEntries(new FormData(form)))});
      toast('Listing contacts saved.');
    }catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  });
}
function bindAdminAuth() {
  const form=$('#adminAuthForm');
  form?.addEventListener('submit',async(event)=>{
    event.preventDefault();
    const button=$('button[type="submit"]',form),status=$('.admin-form-status',form);
    const {confirmPassword,...credentials}=Object.fromEntries(new FormData(form));
    if(confirmPassword!==undefined&&confirmPassword!==credentials.password){
      status.textContent='The passwords do not match.';
      return;
    }
    const action=form.dataset.action;
    button.disabled=true;
    status.textContent='';
    try{
      await api(adminPath(`auth/${action}`),{method:'POST',body:JSON.stringify(credentials)});
      if(action==='setup')toast('Super Admin account created. Sign in with your new credentials.');
      else sessionChannel?.postMessage('changed');
      await render();
    }catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  });
  $('[data-admin-logout]')?.addEventListener('click',async(event)=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{
      await api(adminPath('auth/logout'),{method:'POST'});
      setSession({authenticated:false,role:'customer'});
      sessionChannel?.postMessage('changed');
      history.replaceState({},'',adminRoot);
      await render();
    }catch(error){toast(error.message);}
    finally{button.disabled=false;}
  });
}
function bindAdmin() {
  $('#newListing')?.addEventListener('click',()=>showListingModal());
  $('#manageListings')?.addEventListener('click',()=>go(adminPath('listings')));
  $('#manageInquiries')?.addEventListener('click',()=>go(adminPath('inquiries')));
  $('#enableNotifications')?.addEventListener('click',async()=>{
    if(!('Notification' in window)){toast('This browser does not support desktop alerts.');return;}
    try{const permission=await Notification.requestPermission();if(permission==='granted')$('#enableNotifications').textContent='Alerts enabled';toast(permission==='granted'?'Inquiry alerts enabled.':'Alerts were not enabled.');}catch{toast('Could not enable alerts in this browser.');}
  });
  bindAdminRows(document);
}

function bindAdminRows(root){
  root.querySelectorAll('[data-edit]').forEach((button)=>button.addEventListener('click',async()=>{
    button.disabled=true;
    try{const response=await api(`/api/admin/listings/${encodeURIComponent(button.dataset.edit)}`);showListingModal(response.listing);}
    catch(error){toast(error.message);}
    finally{button.disabled=false;}
  }));
  root.querySelectorAll('[data-details]').forEach((button)=>button.addEventListener('click',async()=>{
    button.disabled=true;
    try{
      const response=await api(`/api/admin/listings/${encodeURIComponent(button.dataset.details)}`);
      document.body.insertAdjacentHTML('beforeend',listingDetailModal(response.listing));
      const modal=$('.modal-backdrop:last-child'),close=()=>modal.remove();
      $('.modal-x',modal).addEventListener('click',close);$('[data-close-detail]',modal).addEventListener('click',close);
      $('[data-edit-detail]',modal).addEventListener('click',()=>{close();showListingModal(response.listing);});
      modal.addEventListener('click',(event)=>{if(event.target===modal)close();});
    }catch(error){toast(error.message);}
    finally{button.disabled=false;}
  }));
  root.querySelectorAll('[data-archive]').forEach((button)=>button.addEventListener('click',async()=>{if(!confirm('Archive this listing? It will no longer appear in the marketplace.'))return;try{await api(`/api/admin/listings/${encodeURIComponent(button.dataset.archive)}`,{method:'DELETE'});toast('Listing archived');await render();}catch(error){toast(error.message);}}));
  root.querySelectorAll('[data-inquiry-status]').forEach((button)=>button.addEventListener('click',async()=>{try{await api(`/api/admin/inquiries/${encodeURIComponent(button.dataset.inquiryStatus)}`,{method:'PATCH',body:JSON.stringify({status:button.dataset.nextStatus})});toast('Inquiry status updated');await render();}catch(error){toast(error.message);}}));
}
async function adminPage(path,number) {
  state.adminData=null;
  try {
    await refreshSession();
    if(number!==renderNumber)return '';
    if(!state.session.authenticated){
      if(adminRole==='super_admin'&&(await api(adminPath('auth/status'))).setupRequired)return adminGate('setup');
      return adminGate();
    }
    if(state.session.role===adminRole&&state.session.mustChangePassword)return adminGate('password');
    if(!canManageMarketplace())return adminDenied();
    if(path===adminPath('contact')) {
      const {contact}=await api('/api/admin/contact');
      return adminContactPage(contact);
    }
    if(path===adminPath('accounts')) {
      const {admins,entry}=await api('/api/admin/accounts');
      return adminAccounts(admins,entry);
    }
    const data=await loadAdminData(path);
    if(number!==renderNumber)return '';
    state.adminData=data;
    return adminView(path,data);
  } catch(error) {
    if(number!==renderNumber)return '';
    state.adminData=null;
    return `${header()}<main class="admin-gate"><div class="gate-card"><div class="kicker">Dashboard unavailable</div><h1>We couldn’t load the dashboard</h1><p>${escapeHtml(error.message)}</p><button class="btn primary" data-retry>Try again</button></div></main>`;
  }
}
function patchAdminLiveRegions(path,data){
  const template=document.createElement('template');
  template.innerHTML=adminView(path,data);
  const current=new Map([...document.querySelectorAll('#app [data-live-region]')].map(node=>[node.dataset.liveRegion,node]));
  const scrollTop=window.scrollY;
  for(const next of template.content.querySelectorAll('[data-live-region]')){
    const region=current.get(next.dataset.liveRegion);
    if(!region||region.contains(document.activeElement)||region.innerHTML===next.innerHTML)continue;
    const scrollLeft=region.scrollLeft;
    region.replaceChildren(...next.childNodes);
    if(region.scrollLeft!==scrollLeft)region.scrollLeft=scrollLeft;
    bindAdminRows(region);
  }
  if(window.scrollY!==scrollTop)window.scrollTo({top:scrollTop,behavior:'instant'});
}

function startAdminLiveUpdates(path,number) {
  clearInterval(state.liveTimer);
  let loading=false;
  const canPatch=()=>number===renderNumber&&path===location.pathname&&document.visibilityState==='visible'&&!document.querySelector('.modal-backdrop, dialog[open]');
  state.liveTimer=setInterval(async()=>{
    if(loading||!canPatch())return;
    loading=true;
    try{
      const data=await loadAdminData(path);
      if(!canPatch())return;
      const total=Number(data.overview.metrics.inquiries30d||0);
      const previousTotal=state.lastInquiryTotal;
      state.lastInquiryTotal=total;
      state.adminData=data;
      patchAdminLiveRegions(path,data);
      if(previousTotal!==null&&total>previousTotal){
        const difference=total-previousTotal;toast(`${difference===1?'New inquiry received':`${difference} new inquiries received`}.`);
        if('Notification' in window&&Notification.permission==='granted')new Notification('New TAFTAF inquiry',{body:'A client has sent a property inquiry.',tag:'taftaf-inquiry'});
      }
    }catch{if(number===renderNumber)await checkSession();}
    finally{loading=false;}
  },10000);
}
async function render() {
  const number=++renderNumber,path=location.pathname,app=$('#app');
  clearInterval(state.liveTimer);
  if(number!==1||!app.firstElementChild)app.innerHTML='<main class="loading-screen"><span class="loader"></span><p>Loading TAFTAF…</p></main>';
  try {
    if(isAdminPath(path)) {
      document.title='TAFTAF Admin';
      const page=await adminPage(path,number);
      if(number!==renderNumber||location.pathname!==path)return;
      app.innerHTML=page;bindCommon();bindAdminAccounts();bindAdminContact();bindAdminAuth();
      if(canManageMarketplace()&&state.adminData){
        const total=Number(state.adminData.overview.metrics.inquiries30d||0);
        if(state.lastInquiryTotal===null)state.lastInquiryTotal=total;
        bindAdmin();startAdminLiveUpdates(path,number);
      }
      return;
    }
    if(path.startsWith('/properties/')) {
      const id=path.split('/')[2],response=await api(`/api/listings/${encodeURIComponent(id)}`),item=response.listing;
      if(number!==renderNumber)return;
      document.title=`${item.title} in ${item.place} | TAFTAF`;
      state.listings=state.listings.filter((listing)=>listing.id!==item.id).concat(item);
      app.innerHTML=detailPage(item.id);
      fetch(`/api/listings/${encodeURIComponent(item.id)}/view`,{method:'POST',credentials:'same-origin',keepalive:true}).catch(()=>{});
    }else if(path==='/'||path==='/properties'){
      const filters=path==='/properties'?location.search:'';
      const payload=await api(`/api/listings${filters}`);
      if(number!==renderNumber)return;
      state.listings=payload.listings||[];
      document.title=path==='/'?'TAFTAF Kenya Property Marketplace | Find it. Own it. Live it.':'Properties for Sale, Rent & Short Stay in Kenya | TAFTAF';
      app.innerHTML=path==='/properties'?propertiesPage():home();
    }else{
      document.title='Page not found | TAFTAF';
      app.innerHTML=pageNotFound();
    }
  } catch(error) {
    if(number!==renderNumber)return;
    if(error.status===404){document.title='Page not found | TAFTAF';app.innerHTML=pageNotFound();}
    else app.innerHTML=`${header()}<main class="admin-gate"><div class="gate-card"><div class="kicker">TAFTAF marketplace</div><h1>We couldn’t load this page</h1><p>${escapeHtml(error.message)}</p><button class="btn primary" data-retry>Try again</button></div></main>${footer()}`;
  }
  bindCommon();
}
function pageNotFound(){
  return `${header()}<main class="wrap section"><h1>Page not found</h1><a class="btn primary" href="/properties" data-go="/properties">Browse properties</a></main>${footer()}`;
}
window.addEventListener('popstate',render);
window.addEventListener('pagehide',(event)=>{
  clearTimeout(activityTimer);
  if(event.persisted&&isAdminPath(location.pathname)){
    document.querySelector('[data-admin-dialog]')?.close();
    document.querySelector('.modal-backdrop .modal-x')?.click();
    $('#app').replaceChildren();
  }
});
window.addEventListener('pageshow',(event)=>{
  if(!event.persisted)return;
  if(isAdminPath(location.pathname))render();
  else checkSession();
});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')checkSession();
  else clearTimeout(activityTimer);
});
for(const event of ['pointerdown','keydown','wheel'])window.addEventListener(event,noteAdminActivity,{capture:true,passive:true});
sessionChannel?.addEventListener('message',()=>checkSession());
render();
if(!isAdminPath(location.pathname))checkSession();
