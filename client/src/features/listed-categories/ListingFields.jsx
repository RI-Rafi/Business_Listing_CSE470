import { useId } from 'react';
import { isHaircutShop } from './catalog.js';
import './listed-categories.css';

export default function ListingFields({ businessCategory, item, onChange }) {
  const listId = useId();
  const haircut = isHaircutShop(businessCategory);
  const listed = haircut && item.stockQuantity !== '' && Number(item.stockQuantity) === 0;
  const setQuantity = stockQuantity => onChange({ ...item, stockQuantity });

  return (
    <>
      {haircut && (
        <div className="listing-type">
          <label htmlFor={`${listId}-type`}>Listing type</label>
          <select id={`${listId}-type`} aria-describedby={`${listId}-hint`} value={listed ? 'listed' : 'stock'}
            onChange={event => setQuantity(event.target.value === 'listed' ? '0' : '1')}>
            <option value="listed">Listed Categories</option>
            <option value="stock">Stocked item</option>
          </select>
          <small id={`${listId}-hint`}>Use quantity 0 for a service. Customers will see photos, a description and the price.</small>
        </div>
      )}
      <label>Quantity
        <input required type="number" min="0" step="1" value={item.stockQuantity} onChange={event => setQuantity(event.target.value)} />
      </label>
      <label>{listed ? 'Listed category' : 'Category'}
        <input maxLength="100" value={item.category} list={listed ? listId : undefined}
          placeholder={listed ? 'Choose or type a category' : undefined}
          onChange={event => onChange({ ...item, category: event.target.value })} />
      </label>
      {listed && <datalist id={listId}>
        {['Haircuts', 'Beard care', 'Hair styling', 'Hair colour', 'Hair treatments'].map(name => <option key={name} value={name} />)}
      </datalist>}
    </>
  );
}
