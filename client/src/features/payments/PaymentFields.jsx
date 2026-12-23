export function ContactFields({ phone }) {
  return <div className="delivery-fields">
    <label>Phone number
      <input required name="phone" type="tel" autoComplete="tel" defaultValue={phone}
        maxLength="20" pattern="[+]?[0-9](?:[ \-]?[0-9]){6,14}" placeholder="01XXXXXXXXX"
        title="Enter a phone number with 7 to 15 digits." />
    </label>
    <label>Street address
      <input required name="address" autoComplete="street-address" minLength="3" maxLength="100" placeholder="House, road and area" />
    </label>
    <div>
      <label>City<input required name="city" autoComplete="address-level2" minLength="2" maxLength="50" /></label>
      <label>Postcode<input required name="postcode" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{4}" maxLength="4" placeholder="4 digits" /></label>
    </div>
  </div>;
}

export function DemoMethods({ channel, setChannel }) {
  return <div className="demo-methods">
    <strong>Choose a test payment method</strong>
    <div>{['bKash', 'Nagad', 'Visa', 'Mastercard'].map(name =>
      <button type="button" key={name} aria-pressed={channel === name} onClick={() => setChannel(name)}>{name}</button>
    )}</div>
    <small>Continue to simulate a successful, failed or cancelled payment. No card number or PIN is needed.</small>
  </div>;
}
