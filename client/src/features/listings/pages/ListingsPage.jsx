import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import { trackBusinessImpressions, trackShopClick } from '../../../api/analytics.js';
import { Link } from 'react-router-dom';
import OwnerDealsPage from '../../deals/pages/OwnerDealsPage.jsx';
import OwnerProductManager from '../components/OwnerProductManager.jsx';
import BusinessThumbnail, { businessPayload } from '../components/BusinessThumbnail.jsx';
import ServicePeople from '../../services/components/ServicePeople.jsx';

const categoryOptions = ['Haircut', 'Groceries', 'Stationery', 'Hardware Store', 'Hotel', 'Drycleaning', 'Restaurant', 'Pharmacy', 'Electronics', 'Clothing', 'Bakery', 'Beauty Salon'];
const DIRECTORY_PAGE_SIZE = 20;
const districts = ['Bagerhat','Bandarban','Barguna','Barishal','Bhola','Bogura','Brahmanbaria','Chandpur','Chapainawabganj','Chattogram','Chuadanga','Cox’s Bazar','Cumilla','Dhaka','Dinajpur','Faridpur','Feni','Gaibandha','Gazipur','Gopalganj','Habiganj','Jamalpur','Jashore','Jhalokati','Jhenaidah','Joypurhat','Khagrachhari','Khulna','Kishoreganj','Kurigram','Kushtia','Lakshmipur','Lalmonirhat','Madaripur','Magura','Manikganj','Meherpur','Moulvibazar','Munshiganj','Mymensingh','Naogaon','Narail','Narayanganj','Narsingdi','Natore','Netrokona','Nilphamari','Noakhali','Pabna','Panchagarh','Patuakhali','Pirojpur','Rajbari','Rajshahi','Rangamati','Rangpur','Satkhira','Shariatpur','Sherpur','Sirajganj','Sunamganj','Sylhet',' Tangail','Thakurgaon'].map((name) => name.trim());
function rememberCategory(value) {
  const name = value.trim();
  if (!name) return;
  const history = JSON.parse(localStorage.getItem('local-listing-category-history') || '[]');
  history.push(name);
  localStorage.setItem('local-listing-category-history', JSON.stringify(history));
}
function topCategories() {
  const counts = new Map();
  for (const name of JSON.parse(localStorage.getItem('local-listing-category-history') || '[]')) counts.set(name, (counts.get(name) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name]) => name);
}

export default function ListingsPage({ directory = false, user }) {
  const [business, setBusiness] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [businessForm, setBusinessForm] = useState({ name: '', category: '', city: '', address: '', description: '', websiteUrl: '', servicePersonRequired: false, serviceName: '', seatCount: 0 });
  const [popularCategories, setPopularCategories] = useState([]);
  const [allBusinesses, setAllBusinesses] = useState([]);
  const [directoryOffset, setDirectoryOffset] = useState(0);
  const [directoryHasMore, setDirectoryHasMore] = useState(false);
  const [directoryLoadingMore, setDirectoryLoadingMore] = useState(false);
  const [myBusinesses, setMyBusinesses] = useState([]);
  const [editing, setEditing] = useState(false);
  const [photoMode, setPhotoMode] = useState('url');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [creatingBusiness, setCreatingBusiness] = useState(false);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profile, setProfile] = useState({ fullName: user?.fullName || '', phone: user?.phone || '', avatarUrl: user?.avatarUrl || '' });
  const businessesToShow = directory ? allBusinesses : myBusinesses;
  const [activeTab, setActiveTab] = useState('listings');

  useEffect(() => {
    if (!notice) return undefined;
    const timeoutId = window.setTimeout(() => setNotice(''), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [notice]);

  const visibleBusinesses = useMemo(
    () =>
      businessesToShow.filter(
        (item) =>
          !directory ||
          !search ||
          [item.name, item.category, item.city, item.area].some((value) =>
            value?.toLowerCase().includes(search.toLowerCase()),
          ),
      ),
    [businessesToShow, directory, search],
  );

  useEffect(() => {
    const load = directory
      ? apiRequest(`/businesses?limit=${DIRECTORY_PAGE_SIZE}&offset=0`).then(({ data }) => {
          setAllBusinesses(data);
          setDirectoryOffset(data.length);
          setDirectoryHasMore(data.length === DIRECTORY_PAGE_SIZE);
        })
      : apiRequest('/businesses/mine').then(({ data: mine }) => {
          setMyBusinesses(mine);
          setAllBusinesses(mine);
          if (mine.length) setBusiness(mine[0]);
        });
    load
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, [directory]);

  async function loadMoreBusinesses() {
    setDirectoryLoadingMore(true);
    try {
      const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), offset: String(directoryOffset) });
      if (search) params.set('search', search);
      const { data } = await apiRequest(`/businesses?${params}`);
      setAllBusinesses((current) => [...current, ...data]);
      setDirectoryOffset((current) => current + data.length);
      setDirectoryHasMore(data.length === DIRECTORY_PAGE_SIZE);
    } catch (requestError) { setError(requestError.message); }
    finally { setDirectoryLoadingMore(false); }
  }

  async function submitDirectorySearch(event) {
    event.preventDefault();
    const nextSearch = searchText.trim();
    setSearch(nextSearch);
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), offset: '0' });
      if (nextSearch) params.set('search', nextSearch);
      const { data } = await apiRequest(`/businesses?${params}`);
      setAllBusinesses(data);
      setDirectoryOffset(data.length);
      setDirectoryHasMore(data.length === DIRECTORY_PAGE_SIZE);
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    if (!directory || loading || !visibleBusinesses.length) return;
    trackBusinessImpressions(
      visibleBusinesses.map((item) => item.id),
      'businesses_page',
    );
  }, [directory, loading, visibleBusinesses]);

  async function createBusiness(event) {
    event.preventDefault();
    setError('');
    try {
      rememberCategory(businessForm.category);
      const { business: created } = await apiRequest('/businesses', { method: 'POST', body: JSON.stringify(await businessPayload(businessForm)) });
      if (businessForm.servicePersonRequired && businessForm.servicePersonEmail) {
        await apiRequest(`/businesses/${created.id}/service-people`, { method: 'POST', body: JSON.stringify({ serviceName: businessForm.serviceName || (/salon|saloon|haircut/i.test(businessForm.category) ? 'Hair Dresser' : 'Service Person'), email: businessForm.servicePersonEmail, seatNumber: 1 }) });
      }
      setBusiness(created);
      setAllBusinesses((current) => [created, ...current]);
      setMyBusinesses((current) => [created, ...current]);
      setCreatingBusiness(false);
      setNotice('Your business page is ready. Add your first item below.');
    } catch (requestError) { setError(requestError.message); }
  }

  async function saveBusiness(event) {
    event.preventDefault();
    setError('');
    try {
      const { business: updated } = await apiRequest(`/businesses/${business.id}`, { method: 'PUT', body: JSON.stringify(await businessPayload(businessForm)) });
      setBusiness(updated); setMyBusinesses((current) => current.map((item) => item.id === updated.id ? updated : item)); setAllBusinesses((current) => current.map((item) => item.id === updated.id ? updated : item)); setEditing(false); setNotice('Business profile updated.');
    } catch (requestError) { setError(requestError.message); }
  }
  async function removeBusiness(id) {
    if (!window.confirm('Remove this business and its shop listings?')) return;
    try { await apiRequest(`/businesses/${id}`, { method: 'DELETE' }); setAllBusinesses((current) => current.filter((item) => item.id !== id)); setMyBusinesses((current) => current.filter((item) => item.id !== id)); if (business?.id === id) setBusiness(null); setNotice('Business listing removed.'); }
    catch (requestError) { setError(requestError.message); }
  }
  async function setPhoto(file) {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 4 * 1024 * 1024) { setError('Choose an image smaller than 4 MB.'); return; }
    const reader = new FileReader(); reader.onload = () => setBusinessForm((form) => ({ ...form, photo: reader.result })); reader.readAsDataURL(file);
  }

  async function saveProfile(event) {
    event.preventDefault();
    try {
      const { user: updated } = await apiRequest('/auth/me', { method: 'PUT', body: JSON.stringify(profile) });
      setProfile({ fullName: updated.fullName, phone: updated.phone || '', avatarUrl: updated.avatarUrl || '' });
      setProfileEditing(false);
      setNotice('Profile updated.');
    } catch (requestError) { setError(requestError.message); }
  }

  function startCreateBusiness() {
    setBusinessForm({ name: '', category: '', city: '', address: '', description: '', photo: '', websiteUrl: '' });
    setCreatingBusiness(true);
    window.setTimeout(() => document.getElementById('create-business-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  }

  function startEditBusiness(item) {
    setBusiness(item);
    setBusinessForm({ name: item.name, category: item.category, city: item.city, address: item.address, description: item.description, photo: item.logo_url || '', websiteUrl: item.website_url || '' });
    setEditing(true);
    setCreatingBusiness(false);
    window.setTimeout(() => document.getElementById('edit-business-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  }

  if (loading && (!directory || allBusinesses.length === 0)) return <section className="page-section"><p>Loading your listings…</p></section>;

  return (
    <section className="listings-page">
      <div className="listings-heading">
        <p className="eyebrow">{directory ? 'Local directory' : 'Owner workspace'}</p>
        <h1>{directory ? 'Businesses' : 'My listings'}</h1>
        <p>{directory ? 'Discover local businesses and explore their virtual shops.' : 'Manage your business pages and product listings.'}</p>
        {directory && (
          <div className="directory-trending-callout">
            <Link className="category-tab" to="/trending">Explore top trending virtual shops →</Link>
          </div>
        )}
      </div>
      {!directory && (
        <div className="owner-tabs">
          <button type="button" className="category-tab" aria-pressed={activeTab === 'listings'} onClick={() => setActiveTab('listings')}>Profile</button>
          <button type="button" className="category-tab" aria-pressed={activeTab === 'deals'} onClick={() => setActiveTab('deals')}>My Deals</button>
        </div>
      )}
      <div hidden={!directory && activeTab === 'deals'}>
        {error && <p className="form-error page-message" role="alert">{error}</p>}
        {notice && <p className="form-success page-message" role="status">{notice}</p>}
        {!directory && <section className="owner-profile">
          <div className="owner-profile-info">{profile.avatarUrl ? <img src={profile.avatarUrl} alt="Profile" /> : <span className="owner-profile-placeholder">{profile.fullName.slice(0, 1).toUpperCase()}</span>}<div><p className="eyebrow">Owner details</p><h2>{profile.fullName || user?.email}</h2><p>{user?.email}</p><p>{profile.phone || 'Phone number not added'}</p></div></div>
          <div className="owner-profile-actions"><button className="button button-small" onClick={() => setProfileEditing((value) => !value)}>Edit profile</button><button className="button button-small" onClick={startCreateBusiness}>Create Business</button></div>
          {profileEditing && <form className="profile-edit-form" onSubmit={saveProfile}><label>Full name<input required minLength="2" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} /></label><label>Phone number<input type="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></label><label>Profile photo URL<input type="url" value={profile.avatarUrl} onChange={(e) => setProfile({ ...profile, avatarUrl: e.target.value })} /></label><button className="button button-small">Save profile</button></form>}
        </section>}
        <section className="directory-list" id={!directory ? 'owner-businesses' : undefined}><h2>{directory ? 'All businesses' : 'Your businesses'}</h2>{directory && <form className="business-search" onSubmit={submitDirectorySearch}><input aria-label="Search businesses" placeholder="Search by name, category, or district" value={searchText} onChange={(event) => setSearchText(event.target.value)} /><button className="button">Search business</button></form>}<div className="directory-grid">{visibleBusinesses.map((item) => <article className="directory-card" key={item.id}>{(item.cover_image_url || item.logo_url) && <img loading="lazy" decoding="async" src={item.cover_image_url || item.logo_url} alt={`${item.name} business`} />}<p className="eyebrow">{item.category}{item.area ? ` · ${item.area}` : ''} · {item.city}</p><h3>{item.name}</h3><p>{item.description}</p>{directory ? <Link className="button button-small" to={`/businesses/${item.id}`} state={{ source: 'businesses_page' }} onClick={() => trackShopClick(item.id, 'businesses_page')}>View virtual shop</Link> : <>
                <div className="owner-shop-actions">
                  <Link className="category-tab" to={`/businesses/${item.id}`} state={{ source: 'owner_workspace' }} onClick={() => trackShopClick(item.id, 'owner_workspace')}>View virtual shop</Link>
                  <button type="button" className="category-tab" onClick={() => startEditBusiness(item)}>Edit profile</button>
                  <button type="button" className="category-tab" onClick={() => removeBusiness(item.id)}>Remove</button>
                </div>
                <OwnerProductManager businessId={item.id} /></>}</article>)}</div>{directory && directoryHasMore && <button className="button" disabled={directoryLoadingMore || loading} onClick={loadMoreBusinesses}>{directoryLoadingMore ? 'Loading...' : 'Load more businesses'}</button>}</section>
        {!directory && business && editing && <><form id="edit-business-section" className="listing-form business-form" onSubmit={saveBusiness}><h2>Edit business profile</h2><label>Business name<input required value={businessForm.name || ''} onChange={(e) => setBusinessForm({...businessForm,name:e.target.value})}/></label><label>Category<input required list="business-categories" value={businessForm.category || ''} onFocus={() => setPopularCategories(topCategories())} onBlur={() => rememberCategory(businessForm.category || '')} onChange={(e) => setBusinessForm({...businessForm,category:e.target.value})}/><datalist id="business-categories">{[...new Set([...categoryOptions,...popularCategories])].map(x=><option key={x} value={x}/>)}</datalist>{popularCategories.map((x)=><button type="button" className="category-tab" key={x} onClick={()=>setBusinessForm({...businessForm,category:x})}>{x}</button>)}</label><label>District<select required value={businessForm.city || ''} onChange={(e)=>setBusinessForm({...businessForm,city:e.target.value})}>{districts.map(x=><option key={x}>{x}</option>)}</select></label><label>Address<input value={businessForm.address || ''} onChange={(e)=>setBusinessForm({...businessForm,address:e.target.value})}/></label><label>Website URL (optional)<input type="url" placeholder="https://your-shop-website.com" value={businessForm.websiteUrl || ''} onChange={(e)=>setBusinessForm({...businessForm,websiteUrl:e.target.value})}/></label><label>About<textarea value={businessForm.description || ''} onChange={(e)=>setBusinessForm({...businessForm,description:e.target.value})}/></label><label>Business photo source<select value={photoMode} onChange={(e)=>setPhotoMode(e.target.value)}><option value="url">Image URL</option><option value="file">Upload image</option></select></label>{photoMode==='url'?<label>Photo URL<input value={businessForm.photo || ''} onChange={(e)=>setBusinessForm({...businessForm,photo:e.target.value})}/></label>:<label>Photo file<input type="file" accept="image/*" onChange={(e)=>setPhoto(e.target.files[0])}/></label>}<BusinessThumbnail file={businessForm.thumbnailFile} logo={businessForm.photo} onChange={thumbnailFile => setBusinessForm(current => ({ ...current, thumbnailFile }))} saved={business.cover_image_url} /><button className="button">Save changes</button><button type="button" className="category-tab" onClick={()=>setEditing(false)}>Cancel</button></form><ServicePeople businessId={business.id} category={business.category} isOwner canManage /></>}
        {!directory && (!business || creatingBusiness) ? (
          <form id="create-business-section" className="listing-form business-form create-business-form" onSubmit={createBusiness}>
            <div><p className="eyebrow">New storefront</p><h2>Create Business Page</h2></div>
            <label>Business name<input required minLength="2" maxLength="160" value={businessForm.name} onChange={(event) => setBusinessForm({ ...businessForm, name: event.target.value })} /></label>
            <label>Category<input required list="business-categories" placeholder="Choose or enter a category" maxLength="100" value={businessForm.category} onFocus={() => setPopularCategories(topCategories())} onBlur={() => rememberCategory(businessForm.category)} onChange={(event) => setBusinessForm({ ...businessForm, category: event.target.value })} /><datalist id="business-categories">{[...new Set([...categoryOptions, ...popularCategories])].map((category) => <option key={category} value={category} />)}</datalist>{popularCategories.map((category) => <button type="button" className="category-tab" key={category} onClick={() => setBusinessForm({ ...businessForm, category })}>{category}</button>)}</label>
            <div className="field-wide service-create-fields"><label><span>Service person required?</span><select value={businessForm.servicePersonRequired ? 'yes' : 'no'} onChange={(event) => { const required = event.target.value === 'yes'; setBusinessForm({ ...businessForm, servicePersonRequired: required, seatCount: required ? (businessForm.seatCount || 1) : 0, serviceName: /salon|saloon|haircut/i.test(businessForm.category) ? 'Hair Dresser' : businessForm.serviceName }); }}><option value="no">No</option><option value="yes">Yes</option></select></label>{businessForm.servicePersonRequired && <><label>Service name / call-name<input required placeholder="e.g. Hair Dresser" value={businessForm.serviceName} onChange={(event) => setBusinessForm({ ...businessForm, serviceName: event.target.value })} /></label><label>Shop seats<input type="number" min="1" max="100" value={businessForm.seatCount || 1} onChange={(event) => setBusinessForm({ ...businessForm, seatCount: Number(event.target.value) })} /></label><label>Service person's account email (optional)<input type="email" value={businessForm.servicePersonEmail || ''} onChange={(event) => setBusinessForm({ ...businessForm, servicePersonEmail: event.target.value })} /></label></>}</div>
            <label>District<select required value={businessForm.city} onChange={(event) => setBusinessForm({ ...businessForm, city: event.target.value })}><option value="">Select a district</option>{districts.map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
            <label>Address<input value={businessForm.address} maxLength="500" onChange={(event) => setBusinessForm({ ...businessForm, address: event.target.value })} /></label>
            <label>Website URL (optional)<input type="url" placeholder="https://your-shop-website.com" maxLength="500" value={businessForm.websiteUrl || ''} onChange={(event) => setBusinessForm({ ...businessForm, websiteUrl: event.target.value })} /></label>
            <label>Business photo source<select value={photoMode} onChange={(event) => setPhotoMode(event.target.value)}><option value="url">Image URL</option><option value="file">Upload image</option></select></label>
            {photoMode === 'url' ? <label>Photo URL<input type="url" value={businessForm.photo || ''} onChange={(event) => setBusinessForm({ ...businessForm, photo: event.target.value })} /></label> : <label>Photo file<input type="file" accept="image/*" onChange={(event) => setPhoto(event.target.files[0])} /></label>}
            <BusinessThumbnail file={businessForm.thumbnailFile} logo={businessForm.photo} onChange={thumbnailFile => setBusinessForm(current => ({ ...current, thumbnailFile }))} />
            <label className="field-wide">About your business<textarea rows="3" maxLength="2000" value={businessForm.description} onChange={(event) => setBusinessForm({ ...businessForm, description: event.target.value })} /></label>
            <button className="button">Create business page</button>
          </form>
        ) : null}
      </div>
      {!directory && activeTab === 'deals' && <OwnerDealsPage />}
    </section>
  );
}
