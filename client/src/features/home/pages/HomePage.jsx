const features = [
  { title: 'Virtual shops', copy: 'Explore local businesses and their latest products.' },
  { title: 'Book services', copy: 'Find available providers and reserve a convenient time.' },
  { title: 'Shop locally', copy: 'Order directly from trusted businesses in your community.' },
];

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">Your city, one marketplace</p>
          <h1>Find the people and businesses that keep your city moving.</h1>
          <p className="hero-copy">
            Browse products, book trusted services, and support local owners from one place.
          </p>
          <div className="hero-actions">
            <a className="button" href="#businesses">Explore businesses</a>
            <a className="text-link" href="#services">Find a service</a>
          </div>
        </div>
        <div className="hero-card" aria-label="Platform summary">
          <span>Near you today</span>
          <strong>Products. Services. People.</strong>
          <p>One searchable home for the best of your neighborhood.</p>
        </div>
      </section>

      <section className="feature-grid" id="businesses" aria-label="Platform features">
        {features.map((feature, index) => (
          <article key={feature.title} id={index === 1 ? 'services' : undefined}>
            <span className="feature-number">0{index + 1}</span>
            <h2>{feature.title}</h2>
            <p>{feature.copy}</p>
          </article>
        ))}
      </section>
    </>
  );
}

