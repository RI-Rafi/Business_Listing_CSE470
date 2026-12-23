import BusinessLocationPicker from '../components/BusinessLocationPicker.jsx';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, shopImageUrl } from '../../../api/http.js';
import { trackBusinessImpressions, trackShopClick } from '../../../api/analytics.js';
import { Link, useNavigate } from 'react-router-dom';
import VerificationStatus, { useVerificationUpdates } from '../../verification/VerificationStatus.jsx';
import BusinessThumbnail, { businessPayload } from '../components/BusinessThumbnail.jsx';
import ListingPhoto from '../../bookmarks/components/ListingPhoto.jsx';
import SubscribeButton from '../../subscriptions/SubscribeButton.jsx';
import useSubscriberCounts from '../../subscriptions/useSubscriberCounts.js';
import ShopNotificationForm from '../../notifications/components/ShopNotificationForm.jsx';
import { ProfilePassword } from '../../auth/PasswordForms.jsx';

const OwnerProductManager = lazy(() => import('../components/OwnerProductManager.jsx'));
const OwnerDealsPage = lazy(() => import('../../deals/pages/OwnerDealsPage.jsx'));
const OwnerDashboardPage = lazy(() => import('../../dashboard/pages/OwnerDashboardPage.jsx'));
const ServicePeople = lazy(() => import('../../services/components/ServicePeople.jsx'));

const categoryOptions = ['Haircut', 'Groceries', 'Stationery', 'Hardware Store', 'Hotel', 'Drycleaning', 'Restaurant', 'Pharmacy', 'Electronics', 'Clothing', 'Bakery', 'Beauty Salon'];
const DIRECTORY_PAGE_SIZE = 20;
const districts = ['Bagerhat','Bandarban','Barguna','Barishal','Bhola','Bogura','Brahmanbaria','Chandpur','Chapainawabganj','Chattogram','Chuadanga','Cox’s Bazar','Cumilla','Dhaka','Dinajpur','Faridpur','Feni','Gaibandha','Gazipur','Gopalganj','Habiganj','Jamalpur','Jashore','Jhalokati','Jhenaidah','Joypurhat','Khagrachhari','Khulna','Kishoreganj','Kurigram','Kushtia','Lakshmipur','Lalmonirhat','Madaripur','Magura','Manikganj','Meherpur','Moulvibazar','Munshiganj','Mymensingh','Naogaon','Narail','Narayanganj','Narsingdi','Natore','Netrokona','Nilphamari','Noakhali','Pabna','Panchagarh','Patuakhali','Pirojpur','Rajbari','Rajshahi','Rangamati','Rangpur','Satkhira','Shariatpur','Sherpur','Sirajganj','Sunamganj','Sylhet',' Tangail','Thakurgaon'].map((name) => name.trim());
function categoryHistory() {
  try {
    const history = JSON.parse(localStorage.getItem('local-listing-category-history') || '[]');
    return Array.isArray(history) ? history.filter(name => typeof name === 'string') : [];
  } catch {
    return [];
  }
}

function rememberCategory(value) {
  const name = value.trim();
  if (!name) return;
  try {
    localStorage.setItem('local-listing-category-history', JSON.stringify([...categoryHistory(), name]));
  } catch {
    // Saving a business does not require browser history.
  }
}
function topCategories() {
  const counts = new Map();
  for (const name of categoryHistory()) counts.set(name, (counts.get(name) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name]) => name);
}

function EditBusinessCategory({ value, savedCategory, onChange }) {
  const [directoryCategories, setDirectoryCategories] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/businesses/filters', { signal: controller.signal })
      .then(({ categories }) => {
        if (!controller.signal.aborted) setDirectoryCategories(categories);
      })
      .catch(() => {
        // The built-in and previously used categories are available offline.
      });
    return () => controller.abort();
  }, []);

  const options = useMemo(() => {
    const names = new Map();
    for (const category of [...categoryOptions, ...topCategories(), ...directoryCategories, savedCategory]) {
      const name = category?.trim();
      if (name) names.set(name.toLowerCase(), name);
    }
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [directoryCategories, savedCategory]);

  return (
    <div className="edit-category-field">
      <label htmlFor="edit-business-category"><span className="required-label">Category</span></label>
      <div className="edit-category-controls">
        <input id="edit-business-category" list="edit-category-options" required pattern=".*\S.*" maxLength={100}
          placeholder="Type a category" value={value} onChange={event => onChange(event.target.value)} />
        <datalist id="edit-category-options">{options.map(name => <option key={name} value={name} />)}</datalist>
        <select aria-label="Browse all categories" value="" onChange={event => onChange(event.target.value)}>
          <option value="" disabled>Browse</option>
          {options.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>
    </div>
  );
}

export default function ListingsPage({ directory = false, user }) {
  const navigate = useNavigate();
  const verificationRevision = useVerificationUpdates();
  const [creating, setCreating] = useState(false);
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
  const [search, setSearch] = useState({ term: '' });
  const currentLoad = useRef(null);
  const [creatingBusiness, setCreatingBusiness] = useState(false);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profile, setProfile] = useState({ fullName: user?.fullName || '', phone: user?.phone || '', avatarUrl: user?.avatarUrl || '' });
  const visibleBusinesses = directory ? allBusinesses : myBusinesses;
  const [activeTab, setActiveTab] = useState('listings');
  const counts = useSubscriberCounts(!directory || allBusinesses.some(item => item.owner_id === user.id), user.id);

  function updateSubscription(id, subscribed) {
    setAllBusinesses(current => current.map(item => item.id === id ? { ...item, is_subscribed: subscribed } : item));
  }

  useEffect(() => {
    if (!notice) return undefined;
    const timeoutId = window.setTimeout(() => setNotice(''), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [notice]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    currentLoad.current = controller;
    setLoading(true);
    setDirectoryLoadingMore(false);
    setError('');
    const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), offset: '0' });
    if (search.term) params.set('search', search.term);
    apiRequest(directory ? '/businesses?' + params : '/businesses/mine', { signal })
      .then(({ data }) => {
        if (signal.aborted) return;
        if (directory) {
          setAllBusinesses(data);
          setDirectoryOffset(data.length);
          setDirectoryHasMore(data.length === DIRECTORY_PAGE_SIZE);
        } else {
          setMyBusinesses(data);
          setBusiness(current => data.find(item => item.id === current?.id) || data[0] || null);
        }
      })
      .catch(err => { if (!signal.aborted) setError(err.message); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [directory, verificationRevision, search]);

  async function loadMoreBusinesses() {
    const { signal } = currentLoad.current;
    setDirectoryLoadingMore(true);
    try {
      const params = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE), offset: String(directoryOffset) });
      if (search.term) params.set('search', search.term);
      const { data } = await apiRequest('/businesses?' + params, { signal });
      if (signal.aborted) return;
      setAllBusinesses(current => [...current, ...data]);
      setDirectoryOffset(current => current + data.length);
      setDirectoryHasMore(data.length === DIRECTORY_PAGE_SIZE);
    } catch (err) { if (!signal.aborted) setError(err.message); }
    finally { if (!signal.aborted) setDirectoryLoadingMore(false); }
  }

  function submitDirectorySearch(event) {
    event.preventDefault();
    setSearch({ term: searchText.trim() });
  }

  useEffect(() => {
    if (!directory || loading || !visibleBusinesses.length) return;
    trackBusinessImpressions(
      visibleBusinesses.map((item) => item.id),
      'businesses_page',
    );
  }, [directory, loading, visibleBusinesses]);

  const [pinMissing, setPinMissing] = useState(false);

  function hasBusinessLocation(form) {
    if (businessForm.location) return true;
    setPinMissing(true);
    form.querySelector('[data-pick-location]')?.focus();
    return false;
  }

  async function createBusiness(event) {
    event.preventDefault();
    if (creating || !hasBusinessLocation(event.currentTarget)) return;
    setCreating(true);
    setError('');
    try {
      rememberCategory(businessForm.category);
      const { business: created } = await apiRequest('/businesses', { method: 'POST', body: JSON.stringify(await businessPayload(businessForm)) });
      let invitationError = '';
      try {
        if (businessForm.servicePersonRequired && businessForm.servicePersonEmail) {
          await apiRequest(`/businesses/${created.id}/service-people`, { method: 'POST', body: JSON.stringify({
            serviceName: businessForm.serviceName || (/salon|saloon|haircut/i.test(businessForm.category) ? 'Hair Dresser' : 'Service Person'),
            email: businessForm.servicePersonEmail, seatNumber: 1, hourlyWage: Number(businessForm.hourlyWage || 0),
          }) });
        }
      } catch (err) { invitationError = err.message; }
      navigate(`/verification/${created.id}`, { state: { invitationError } });
    } catch (requestError) { setError(requestError.message); }
    finally { setCreating(false); }
  }

  async function saveBusiness(event) {
    event.preventDefault();
    if (!hasBusinessLocation(event.currentTarget)) return;
    setError('');
    try {
      const { business: updated } = await apiRequest(`/businesses/${business.id}`, { method: 'PUT', body: JSON.stringify(await businessPayload(businessForm)) });
      setBusiness(updated); setMyBusinesses((current) => current.map((item) => item.id === updated.id ? updated : item)); setAllBusinesses((current) => current.map((item) => item.id === updated.id ? updated : item)); setEditing(false); setNotice('Business profile updated.');
      rememberCategory(updated.category);
    } catch (requestError) { setError(requestError.message); }
  }
  async function removeBusiness({ id, name }) {
    const message = directory
      ? `Remove “${name}” from Businesses? Its virtual shop will be unavailable. Orders and bookings will be kept.`
      : `Permanently delete “${name}” and its shop listings?`;
    if (!window.confirm(message)) return;
    setError('');
    try {
      if (directory) {
        await apiRequest(`/admin/businesses/${id}/suspend`, { method: 'PATCH' });
        setDirectoryOffset(current => Math.max(0, current - 1));
      } else {
        await apiRequest(`/businesses/${id}`, { method: 'DELETE' });
      }
      setAllBusinesses(current => current.filter(item => item.id !== id));
      setMyBusinesses(current => current.filter(item => item.id !== id));
      if (business?.id === id) setBusiness(null);
      setNotice('Business listing removed.');
    }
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
    setPinMissing(false);
    setBusinessForm({ name: '', category: '', city: '', address: '', description: '', photo: '', websiteUrl: '' });
    setEditing(false);
    setCreatingBusiness(true);
    window.setTimeout(() => document.getElementById('create-business-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  }

  function startEditBusiness(item) {
    setPinMissing(false);
    setBusiness(item);
    // Omit unchanged uploads from JSON. Sending the display URL back would
    // replace the owner's original photo with its generated preview.
    const uploaded = item.logo_url?.startsWith(`/businesses/${item.id}/images/`) || item.logo_url?.startsWith('data:');
    setBusinessForm({
      name: item.name, category: item.category, city: item.city, address: item.address,
      location: item.latitude != null && item.longitude != null
        ? { lat: Number(item.latitude), lng: Number(item.longitude) } : undefined,
      description: item.description, photo: uploaded ? undefined : item.logo_url || '',
      websiteUrl: item.website_url || '',
    });
    setEditing(true);
    setCreatingBusiness(false);
    window.setTimeout(() => document.getElementById('edit-business-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  if (loading && !directory) return <section className="page-section"><p>Loading your listings…</p></section>;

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
          <Link className="category-tab" to="/payments">Order history</Link>
          <Link className="category-tab" to="/services/history">Service history</Link>
          <Link className="category-tab" to="/services/salary-history">Salary history</Link>
          <button type="button" className="category-tab" aria-pressed={activeTab === 'deals'} onClick={() => setActiveTab('deals')}>My Deals</button>
          <button type="button" className="category-tab" aria-pressed={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')}>Dashboard</button>
        </div>
      )}
      <div hidden={!directory && activeTab !== 'listings'}>
        {error && <p className="form-error page-message" role="alert">{error}</p>}
        {notice && <p className="form-success page-message" role="status">{notice}</p>}
        {!directory && <section className="owner-profile">
          <div className="owner-profile-info">{profile.avatarUrl ? <img src={profile.avatarUrl} alt="Profile" /> : <span className="owner-profile-placeholder">{profile.fullName.slice(0, 1).toUpperCase()}</span>}<div><p className="eyebrow">Owner details</p><h2>{profile.fullName || user?.email}</h2><p>{user?.email}</p><p>{profile.phone || 'Phone number not added'}</p></div></div>
          <div className="owner-profile-actions"><button className="button button-small" onClick={() => setProfileEditing((value) => !value)}>Edit profile</button><button className="button button-small" onClick={startCreateBusiness}>Create Business</button></div>
          {profileEditing && <form className="profile-edit-form" onSubmit={saveProfile}><label><span className="required-label">Full name</span><input required minLength="2" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} /></label><label>Phone number<input type="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></label><label>Profile photo URL<input type="url" value={profile.avatarUrl} onChange={(e) => setProfile({ ...profile, avatarUrl: e.target.value })} /></label><button className="button button-small">Save profile</button></form>}
          {profileEditing && <ProfilePassword />}
        </section>}
        <section className="directory-list" id={!directory ? 'owner-businesses' : undefined}><h2>{directory ? 'All businesses' : 'Your businesses'}</h2>{directory && <form className="business-search" onSubmit={submitDirectorySearch}><input aria-label="Search businesses" placeholder="Search by name, category, or district" value={searchText} onChange={(event) => setSearchText(event.target.value)} /><button className="button">Search business</button></form>}
          {directory && loading && <p role="status">Loading businesses…</p>}
          {directory && !loading && !error && !visibleBusinesses.length && <p role="status">No matching businesses found.</p>}
          <div className={directory ? "directory-grid" : "directory-grid owner-business-grid"}>
          {visibleBusinesses.map(item => {
            const owned = !directory || item.owner_id === user.id;
            return <article className="directory-card subscription-card" key={item.id}>
              <ListingPhoto business={item} showBookmark={!owned} />
              <VerificationStatus shop={item} />
              <p className="eyebrow">{item.category}{item.area ? ` · ${item.area}` : ''} · {item.city}</p>
              <div className="business-card-title"><h3>{item.name}</h3>
                {(!directory || user.isMainAdmin) && <button type="button" className="remove-action" aria-label={`Remove ${item.name}`} onClick={() => removeBusiness(item)}>Remove</button>}
              </div>
              <p>{item.description}</p>{item.status === 'suspended' ? (
                <p className="form-error">An administrator removed this shop from the public directory.</p>
              ) : directory ? <div className="directory-shop-actions">
                <Link className="button button-small" to={`/businesses/${item.id}`} state={{ source: 'businesses_page' }} onClick={() => trackShopClick(item.id, 'businesses_page')}>View virtual shop</Link>
                {!owned && <SubscribeButton business={item} onChange={value => updateSubscription(item.id, value)} />}
              </div> : <>
                <div className="owner-shop-actions">
                  <Link className="category-tab" to={`/businesses/${item.id}`} state={{ source: 'owner_workspace' }} onClick={() => trackShopClick(item.id, 'owner_workspace')}>View virtual shop</Link>
                  <Link className="category-tab" to={`/owner/dashboard?businessId=${item.id}`}>Dashboard</Link>
                  <Link className="category-tab" to={`/payments?view=business&businessId=${item.id}`}>Business orders</Link>
                  <Link className="category-tab" to={`/businesses/${item.id}/employees`}>See employee records</Link>
                  {!item.is_verified && <Link className="category-tab" to={`/verification/${item.id}`}>{item.verification_pending ? 'View progress' : 'Verify Business'}</Link>}
                  {!item.verification_pending && <button type="button" className="category-tab" onClick={() => startEditBusiness(item)}>Edit profile</button>}
                </div>
                <Suspense fallback={<p role="status">Loading listing tools…</p>}>
                  <OwnerProductManager businessId={item.id} businessCategory={item.category} />
                </Suspense>
                {item.status === 'active' && <ShopNotificationForm businessId={item.id} isOwner />}
              </>}
              {owned && <div className="subscriber-total"><strong>{counts[item.id] ?? '…'}</strong> Subscribers</div>}
            </article>;
          })}</div>{directory && directoryHasMore && <button className="button" disabled={directoryLoadingMore || loading} onClick={loadMoreBusinesses}>{directoryLoadingMore ? 'Loading...' : 'Load more businesses'}</button>}</section>
        {!directory && business && editing && <>
          <form id="edit-business-section" className="listing-form business-form edit-business-form" onSubmit={saveBusiness}>
            <h2 className="field-wide">Edit business profile</h2>
            <label><span className="required-label">Business name</span>
              <input required value={businessForm.name || ''} onChange={(e) => setBusinessForm({ ...businessForm, name: e.target.value })} />
            </label>
            <EditBusinessCategory value={businessForm.category || ''} savedCategory={business.category}
              onChange={category => setBusinessForm(current => ({ ...current, category }))} />
            <label><span className="required-label">District</span>
              <select required value={businessForm.city || ''} onChange={(e) => setBusinessForm({ ...businessForm, city: e.target.value })}>
                <option value="">Select a district</option>{districts.map(district => <option key={district}>{district}</option>)}
              </select>
            </label>
            <label><span className="required-label">Address</span>
              <input required pattern=".*\S.*" value={businessForm.address || ''} maxLength={500} onChange={(e) => setBusinessForm({ ...businessForm, address: e.target.value })} />
            </label>
            <BusinessLocationPicker key={business.id} location={businessForm.location} invalid={pinMissing && !businessForm.location} onChange={location => { setPinMissing(false); setBusinessForm(current => ({ ...current, location })); }} />
            <label>Business photo source
              <select value={photoMode} onChange={(e) => setPhotoMode(e.target.value)}><option value="url">Image URL</option><option value="file">Upload image</option></select>
            </label>
            {photoMode === 'url'
              ? <label>Photo URL<input value={businessForm.photo || ''} onChange={(e) => setBusinessForm({ ...businessForm, photo: e.target.value })} /></label>
              : <label>Photo file<input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0])} /></label>}
            <label>Website URL (optional)<input type="url" placeholder="https://your-shop-website.com" value={businessForm.websiteUrl || ''} onChange={(e) => setBusinessForm({ ...businessForm, websiteUrl: e.target.value })} /></label>
            {businessForm.photo === undefined && <button type="button" className="remove-action" onClick={() => setBusinessForm(form => ({ ...form, photo: '' }))}>Remove saved photo</button>}
            <BusinessThumbnail file={businessForm.thumbnailFile} logo={businessForm.photo ?? shopImageUrl(business.logo_url)} saved={shopImageUrl(business.cover_image_url)} onChange={thumbnailFile => setBusinessForm(current => ({ ...current, thumbnailFile }))} />
            <label className="field-wide">About<textarea rows={3} value={businessForm.description || ''} onChange={(e) => setBusinessForm({ ...businessForm, description: e.target.value })} /></label>
            <div className="business-form-actions field-wide">
              <button className="button button-small">Save changes</button>
              <button type="button" className="category-tab" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form>
          <Suspense fallback={<p role="status">Loading staff…</p>}>
            <ServicePeople key={business.id} businessId={business.id} category={business.category}
              ownerEmail={user.email} isOwner canManage />
          </Suspense>
        </>}
        {!directory && (!business || creatingBusiness) ? (
          <form id="create-business-section" className="listing-form business-form create-business-form" onSubmit={createBusiness}>
            <div><p className="eyebrow">New storefront</p><h2>Verify Business</h2></div>
            <label><span className="required-label">Business name</span><input required minLength="2" maxLength="160" value={businessForm.name} onChange={(event) => setBusinessForm({ ...businessForm, name: event.target.value })} /></label>
            <label><span className="required-label">Category</span><input required list="business-categories" placeholder="Choose or enter a category" maxLength="100" value={businessForm.category} onFocus={() => setPopularCategories(topCategories())} onBlur={() => rememberCategory(businessForm.category)} onChange={(event) => setBusinessForm({ ...businessForm, category: event.target.value })} /><datalist id="business-categories">{[...new Set([...categoryOptions, ...popularCategories])].map((category) => <option key={category} value={category} />)}</datalist>{popularCategories.map((category) => <button type="button" className="category-tab" key={category} onClick={() => setBusinessForm({ ...businessForm, category })}>{category}</button>)}</label>
            <div className="field-wide service-create-fields"><label><span>Service person required?</span><select value={businessForm.servicePersonRequired ? 'yes' : 'no'} onChange={(event) => { const required = event.target.value === 'yes'; setBusinessForm({ ...businessForm, servicePersonRequired: required, seatCount: required ? (businessForm.seatCount || 1) : 0, serviceName: /salon|saloon|haircut/i.test(businessForm.category) ? 'Hair Dresser' : businessForm.serviceName }); }}><option value="no">No</option><option value="yes">Yes</option></select></label>{businessForm.servicePersonRequired && <><label><span className="required-label">Service name / call-name</span><input required placeholder="e.g. Hair Dresser" value={businessForm.serviceName} onChange={(event) => setBusinessForm({ ...businessForm, serviceName: event.target.value })} /></label><label><span className="required-label">Shop seats</span><input required type="number" min="1" max="100" value={businessForm.seatCount || 1} onChange={(event) => setBusinessForm({ ...businessForm, seatCount: Number(event.target.value) })} /></label><label>Service person's account email (optional)<input type="email" value={businessForm.servicePersonEmail || ''} onChange={(event) => setBusinessForm({ ...businessForm, servicePersonEmail: event.target.value })} /></label></>}</div>
            {businessForm.servicePersonRequired && businessForm.servicePersonEmail && <label>Base rate (৳ / hour)
              <input type="number" required min="0" max="9999999999.99" step="0.01" value={businessForm.hourlyWage ?? ''}
                onChange={event => setBusinessForm({ ...businessForm, hourlyWage: event.target.value })} />
            </label>}
            <label><span className="required-label">District</span><select required value={businessForm.city} onChange={(event) => setBusinessForm({ ...businessForm, city: event.target.value })}><option value="">Select a district</option>{districts.map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
            <label><span className="required-label">Address</span><input required pattern=".*\S.*" value={businessForm.address} maxLength="500" onChange={(event) => setBusinessForm({ ...businessForm, address: event.target.value })} /></label>
            <BusinessLocationPicker location={businessForm.location} invalid={pinMissing && !businessForm.location} onChange={location => { setPinMissing(false); setBusinessForm(current => ({ ...current, location })); }} />
            <label>Website URL (optional)<input type="url" placeholder="https://your-shop-website.com" maxLength="500" value={businessForm.websiteUrl || ''} onChange={(event) => setBusinessForm({ ...businessForm, websiteUrl: event.target.value })} /></label>
            <label>Business photo source<select value={photoMode} onChange={(event) => setPhotoMode(event.target.value)}><option value="url">Image URL</option><option value="file">Upload image</option></select></label>
            {photoMode === 'url' ? <label>Photo URL<input type="url" value={businessForm.photo || ''} onChange={(event) => setBusinessForm({ ...businessForm, photo: event.target.value })} /></label> : <label>Photo file<input type="file" accept="image/*" onChange={(event) => setPhoto(event.target.files[0])} /></label>}
            <BusinessThumbnail file={businessForm.thumbnailFile} logo={businessForm.photo} onChange={thumbnailFile => setBusinessForm(current => ({ ...current, thumbnailFile }))} />
            <label className="field-wide">About your business<textarea rows="3" maxLength="2000" value={businessForm.description} onChange={(event) => setBusinessForm({ ...businessForm, description: event.target.value })} /></label>
            <div className="business-form-actions field-wide"><button disabled={creating} className="button button-small">{creating ? 'Saving shop…' : 'Verify Business'}</button></div>
          </form>
        ) : null}
      </div>
      {!directory && activeTab === 'deals' && <Suspense fallback={<p role="status">Loading deals…</p>}><OwnerDealsPage /></Suspense>}
      {!directory && activeTab === 'dashboard' && <Suspense fallback={<p role="status">Loading dashboard…</p>}><OwnerDashboardPage embedded /></Suspense>}
    </section>
  );
}
