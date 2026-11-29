import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import { Link } from 'react-router-dom';
import MarketInventory from '../../individual-listings/components/MarketInventory.jsx';

const categoryOptions = ['Haircut', 'Groceries', 'Stationery', 'Hardware Store', 'Hotel', 'Drycleaning', 'Restaurant', 'Pharmacy', 'Electronics', 'Clothing', 'Bakery', 'Beauty Salon'];
async function fetchAllBusinesses() {
  const all = [];
  for (let offset = 0; ; offset += 100) {
    const { data } = await apiRequest(`/businesses?limit=100&offset=${offset}`);
    all.push(...data);
    if (data.length < 100) return all;
  }
}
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
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [businessForm, setBusinessForm] = useState({ name: '', category: '', city: '', address: '', description: '' });
  const [productForm, setProductForm] = useState({ name: '', category: '', price: '', stockQuantity: '1', description: '' });
  const [popularCategories, setPopularCategories] = useState([]);
  const [allBusinesses, setAllBusinesses] = useState([]);
  const [myBusinesses, setMyBusinesses] = useState([]);
  const [editing, setEditing] = useState(false);
  const [photoMode, setPhotoMode] = useState('url');
  const [shopProducts, setShopProducts] = useState({});
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [creatingBusiness, setCreatingBusiness] = useState(false);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profile, setProfile] = useState({ fullName: user?.fullName || '', phone: user?.phone || '', avatarUrl: user?.avatarUrl || '' });
  const businessesToShow = directory ? allBusinesses : myBusinesses;

  useEffect(() => {
    Promise.all([apiRequest('/businesses/mine'), fetchAllBusinesses()])
      .then(async ([{ data: mine }, all]) => {
        setAllBusinesses(all);
        setMyBusinesses(mine);
        if (!mine.length) return;
        setBusiness(mine[0]);
        const { data: items } = await apiRequest(`/businesses/${mine[0].id}/products`);
        setProducts(items);
      })
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  async function createBusiness(event) {
    event.preventDefault();
    setError('');
    try {
      rememberCategory(businessForm.category);
      const { business: created } = await apiRequest('/businesses', { method: 'POST', body: JSON.stringify(businessForm) });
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
      const { business: updated } = await apiRequest(`/businesses/${business.id}`, { method: 'PUT', body: JSON.stringify(businessForm) });
      setBusiness(updated); setMyBusinesses((current) => current.map((item) => item.id === updated.id ? updated : item)); setAllBusinesses((current) => current.map((item) => item.id === updated.id ? updated : item)); setEditing(false); setNotice('Business profile updated.');
    } catch (requestError) { setError(requestError.message); }
  }
  async function removeBusiness(id) {
    if (!window.confirm('Remove this business and its shop listings?')) return;
    try { await apiRequest(`/businesses/${id}`, { method: 'DELETE' }); setAllBusinesses((current) => current.filter((item) => item.id !== id)); setMyBusinesses((current) => current.filter((item) => item.id !== id)); if (business?.id === id) { setBusiness(null); setProducts([]); } setNotice('Business listing removed.'); }
    catch (requestError) { setError(requestError.message); }
  }
  async function viewShop(id) {
    try {
      const { data } = await apiRequest(`/businesses/${id}/products`);
      setShopProducts((current) => ({ ...current, [id]: data }));
    } catch (requestError) { setError(requestError.message); }
  }
  async function setPhoto(file) {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 4 * 1024 * 1024) { setError('Choose an image smaller than 4 MB.'); return; }
    const reader = new FileReader(); reader.onload = () => setBusinessForm((form) => ({ ...form, photo: reader.result })); reader.readAsDataURL(file);
  }

  async function addProduct(event) {
    event.preventDefault();
    setError('');
    try {
      const { product } = await apiRequest(`/businesses/${business.id}/products`, { method: 'POST', body: JSON.stringify(productForm) });
      setProducts((current) => [product, ...current]);
      setProductForm({ name: '', category: '', price: '', stockQuantity: '1', description: '' });
      setNotice('Item added to your listings.');
    } catch (requestError) { setError(requestError.message); }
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
    setBusinessForm({ name: '', category: '', city: '', address: '', description: '', photo: '' });
    setCreatingBusiness(true);
    window.setTimeout(() => document.getElementById('create-business-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  }

  if (loading) return <section className="page-section"><p>Loading your listings…</p></section>;

  return (
    <section className="listings-page">
      <div className="listings-heading">
        <p className="eyebrow">{directory ? 'Local directory' : 'Owner workspace'}</p>
        <h1>{directory ? 'Businesses' : 'My listings'}</h1>
        <p>{directory ? 'Discover local businesses and explore their virtual shops.' : 'Manage your business pages and product listings.'}</p>
      </div>
      {error && <p className="form-error page-message" role="alert">{error}</p>}
      {notice && <p className="form-success page-message" role="status">{notice}</p>}
      {!directory && <section className="owner-profile">
        <div className="owner-profile-info">{profile.avatarUrl ? <img src={profile.avatarUrl} alt="Profile" /> : <span className="owner-profile-placeholder">{profile.fullName.slice(0, 1).toUpperCase()}</span>}<div><p className="eyebrow">Owner details</p><h2>{profile.fullName || user?.email}</h2><p>{user?.email}</p><p>{profile.phone || 'Phone number not added'}</p></div></div>
        <div className="owner-profile-actions"><button className="button button-small" onClick={() => setProfileEditing((value) => !value)}>Edit profile</button><button className="button button-small" onClick={startCreateBusiness}>Create Business</button></div>
        {profileEditing && <form className="profile-edit-form" onSubmit={saveProfile}><label>Full name<input required minLength="2" value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} /></label><label>Phone number<input type="tel" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></label><label>Profile photo URL<input type="url" value={profile.avatarUrl} onChange={(e) => setProfile({ ...profile, avatarUrl: e.target.value })} /></label><button className="button button-small">Save profile</button></form>}
      </section>}
      <section className="directory-list" id={!directory ? 'owner-businesses' : undefined}><h2>{directory ? 'All businesses' : 'Your businesses'}</h2>{directory && <form className="business-search" onSubmit={(event) => { event.preventDefault(); setSearch(searchText.trim()); }}><input aria-label="Search businesses" placeholder="Search by name, category, or district" value={searchText} onChange={(event) => setSearchText(event.target.value)} /><button className="button">Search business</button></form>}<div className="directory-grid">{businessesToShow.filter((item) => !directory || !search || [item.name, item.category, item.city].some((value) => value?.toLowerCase().includes(search.toLowerCase()))).map((item) => <article className="directory-card" key={item.id}>{item.logo_url && <img src={item.logo_url} alt={`${item.name} business`} />}<p className="eyebrow">{item.category} · {item.city}</p><h3>{item.name}</h3><p>{item.description}</p>{directory ? <Link className="button button-small" to={`/businesses/${item.id}`}>View virtual shop</Link> : <><button className="category-tab" onClick={() => viewShop(item.id)}>View virtual shop</button>{shopProducts[item.id] && <ul className="shop-items">{shopProducts[item.id].map((product) => <li key={product.id}><strong>{product.name}</strong><span>৳{Number(product.price).toLocaleString('en-BD')}</span><small>{product.description}</small></li>)}</ul>}<div><button className="category-tab" onClick={() => { setBusiness(item); setBusinessForm({ ...item, photo: item.logo_url || '' }); setEditing(true); }}>Edit profile</button> <button className="category-tab" onClick={() => removeBusiness(item.id)}>Remove</button></div></>}{item.category?.trim().toLowerCase()==='market'&&<MarketInventory businessId={item.id} isOwner={myBusinesses.some((owned)=>owned.id===item.id)}/>}</article>)}</div></section>
      {!directory && business && editing && <form className="listing-form business-form" onSubmit={saveBusiness}><h2>Edit business profile</h2><label>Business name<input required value={businessForm.name || ''} onChange={(e) => setBusinessForm({...businessForm,name:e.target.value})}/></label><label>Category<input required list="business-categories" value={businessForm.category || ''} onFocus={() => setPopularCategories(topCategories())} onBlur={() => rememberCategory(businessForm.category || '')} onChange={(e) => setBusinessForm({...businessForm,category:e.target.value})}/><datalist id="business-categories">{[...new Set([...categoryOptions,...popularCategories])].map(x=><option key={x} value={x}/>)}</datalist>{popularCategories.map((x)=><button type="button" className="category-tab" key={x} onClick={()=>setBusinessForm({...businessForm,category:x})}>{x}</button>)}</label><label>District<select required value={businessForm.city || ''} onChange={(e)=>setBusinessForm({...businessForm,city:e.target.value})}>{districts.map(x=><option key={x}>{x}</option>)}</select></label><label>Address<input value={businessForm.address || ''} onChange={(e)=>setBusinessForm({...businessForm,address:e.target.value})}/></label><label>About<textarea value={businessForm.description || ''} onChange={(e)=>setBusinessForm({...businessForm,description:e.target.value})}/></label><label>Business photo source<select value={photoMode} onChange={(e)=>setPhotoMode(e.target.value)}><option value="url">Image URL</option><option value="file">Upload image</option></select></label>{photoMode==='url'?<label>Photo URL<input value={businessForm.photo || ''} onChange={(e)=>setBusinessForm({...businessForm,photo:e.target.value})}/></label>:<label>Photo file<input type="file" accept="image/*" onChange={(e)=>setPhoto(e.target.files[0])}/></label>}<button className="button">Save changes</button><button type="button" className="category-tab" onClick={()=>setEditing(false)}>Cancel</button></form>}
      {!directory && (!business || creatingBusiness) ? (
        <form id="create-business-section" className="listing-form business-form create-business-form" onSubmit={createBusiness}>
          <div><p className="eyebrow">New storefront</p><h2>Create Business Page</h2></div>
          <label>Business name<input required minLength="2" maxLength="160" value={businessForm.name} onChange={(event) => setBusinessForm({ ...businessForm, name: event.target.value })} /></label>
          <label>Category<input required list="business-categories" placeholder="Choose or enter a category" maxLength="100" value={businessForm.category} onFocus={() => setPopularCategories(topCategories())} onBlur={() => rememberCategory(businessForm.category)} onChange={(event) => setBusinessForm({ ...businessForm, category: event.target.value })} /><datalist id="business-categories">{[...new Set([...categoryOptions, ...popularCategories])].map((category) => <option key={category} value={category} />)}</datalist>{popularCategories.map((category) => <button type="button" className="category-tab" key={category} onClick={() => setBusinessForm({ ...businessForm, category })}>{category}</button>)}</label>
          <label>District<select required value={businessForm.city} onChange={(event) => setBusinessForm({ ...businessForm, city: event.target.value })}><option value="">Select a district</option>{districts.map((district) => <option key={district} value={district}>{district}</option>)}</select></label>
          <label>Address<input value={businessForm.address} maxLength="500" onChange={(event) => setBusinessForm({ ...businessForm, address: event.target.value })} /></label>
          <label>Business photo source<select value={photoMode} onChange={(event) => setPhotoMode(event.target.value)}><option value="url">Image URL</option><option value="file">Upload image</option></select></label>
          {photoMode === 'url' ? <label>Photo URL<input type="url" value={businessForm.photo || ''} onChange={(event) => setBusinessForm({ ...businessForm, photo: event.target.value })} /></label> : <label>Photo file<input type="file" accept="image/*" onChange={(event) => setPhoto(event.target.files[0])} /></label>}
          <label className="field-wide">About your business<textarea rows="3" maxLength="2000" value={businessForm.description} onChange={(event) => setBusinessForm({ ...businessForm, description: event.target.value })} /></label>
          <button className="button">Create business page</button>
        </form>
      ) : !directory ? (
        <div className="listings-content">
          <div className="business-summary"><span className="business-avatar">{business.name.slice(0, 1).toUpperCase()}</span><div><p className="eyebrow">{business.category}{business.city ? ` · ${business.city}` : ''}</p><h2>{business.name}</h2></div></div>
          <div className="listing-columns">
            <form className="listing-form" onSubmit={addProduct}>
              <div><p className="eyebrow">New item</p><h2>Add a listing</h2></div>
              <label>Item name<input required minLength="2" maxLength="160" value={productForm.name} onChange={(event) => setProductForm({ ...productForm, name: event.target.value })} /></label>
              <label>Category<input maxLength="100" value={productForm.category} onChange={(event) => setProductForm({ ...productForm, category: event.target.value })} /></label>
              <div className="field-row"><label>Price<input type="number" required min="0" step="0.01" value={productForm.price} onChange={(event) => setProductForm({ ...productForm, price: event.target.value })} /></label><label>Quantity<input type="number" required min="0" step="1" value={productForm.stockQuantity} onChange={(event) => setProductForm({ ...productForm, stockQuantity: event.target.value })} /></label></div>
              <label>Description<textarea rows="3" maxLength="2000" value={productForm.description} onChange={(event) => setProductForm({ ...productForm, description: event.target.value })} /></label>
              <button className="button">Publish item</button>
            </form>
            <section className="product-list" aria-label="Your products">
              <div className="product-list-heading"><div><p className="eyebrow">Your storefront</p><h2>Listed items</h2></div><span className="item-count">{products.length}</span></div>
              {!products.length ? <div className="empty-state"><span>✳</span><h3>Your list is ready</h3><p>Your items will appear here after you add them.</p></div> : <ul>{products.map((product) => <li key={product.id}><div><h3>{product.name}</h3><p>{product.category || product.description || 'Local product'}</p></div><div className="product-price">৳{Number(product.price).toLocaleString('en-BD', { minimumFractionDigits: 2 })}<small>{product.stock_quantity} in stock</small></div></li>)}</ul>}
            </section>
          </div>
        </div>
      ) : null}
    </section>
  );
}
