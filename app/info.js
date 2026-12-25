import "./info.css";

const experience = [
  ["Arise by Infinitas", "Android Developer", "Feb 2024 to present"],
  ["Hiveground", "Android Developer", "Jan 2022 to Feb 2024"],
  ["Institute of Field Robotics (FIBO)", "Android Developer", "Jan to Dec 2021"],
  ["Yannix", "Software Engineer", "Jun to Oct 2020"],
  ["Kanazawa University", "Internship", "Jun to Jul 2019"],
];

const interests = [
  ["Dog", "dog", "A black-and-white husky on a leash"],
  ["Ice skate", "ice-skate", "Pattaraporn on the ice in orange skates"],
  ["Boba tea", "boba-tea", "Pattaraporn sipping boba tea through a red straw"],
];

export default function Info() {
  return (
    <section className="info" aria-labelledby="info">
      <div className="info-body">
        <div className="info-heading">
          <h2 id="info" tabIndex={-1}>Info</h2>
          <div className="arrival-seat" aria-hidden="true" />
        </div>
        <div className="info-profile">
          <img
            src="/info/info-waterfall.webp"
            srcSet="/info/info-waterfall-mobile.webp 480w, /info/info-waterfall.webp 800w"
            sizes="auto, (max-width: 799px) min(calc(100vw - 2rem), 92vw, 28rem), min(30vw, 430px)"
            width="800" height="1000" loading="lazy"
            alt="Pattaraporn wearing a cap in front of a waterfall"
          />
          <div>
            <p className="info-intro">Software engineer specializing in Android, with a background in robotics and VR.</p>
            <h3>Experience</h3>
            <ul className="experience">
              {experience.map(([place, role, dates]) => (
                <li key={place}><strong>{place}</strong><span>{role}</span><span>{dates}</span></li>
              ))}
            </ul>
            <h3>Education</h3>
            <p><strong>King Mongkut’s University of Technology Thonburi, FIBO</strong><br />Bachelor of Engineering<br />Aug 2016 to Jul 2020</p>
          </div>
        </div>
        <div className="info-details">
          <div>
            <h3>Skills</h3>
            <p>Kotlin, Jetpack Compose, Coroutines, Clean + MVVM, Dagger, Retrofit, RoomDB, MAVLink, ROS, Flutter, Next.js, Node.js, Flask, Firebase, Unity, Figma</p>
            <h3>Languages</h3>
            <p>Thai (native), English (intermediate), Japanese (beginner)</p>
          </div>
          <div>
            <h3>Things I like</h3>
            <div className="interests">
              {interests.map(([label, file, alt]) => (
                <figure key={file}>
                  <img src={`/info/like-${file}.webp`} width="480" height="480" loading="lazy" alt={alt} />
                  <figcaption>{label}</figcaption>
                </figure>
              ))}
            </div>
          </div>
          <nav aria-label="Contact">
            <h3>Contact</h3>
            <a className="email" href="mailto:pattaraporngc@gmail.com">Email</a>
            <a href="https://www.linkedin.com/in/pattaraporn-punya-b271391ba/" target="_blank" rel="noopener noreferrer">LinkedIn</a>
            <a href="https://www.instagram.com/nuttemissesjelly/" target="_blank" rel="noopener noreferrer">Instagram</a>
            <div className="contact-seat" aria-hidden="true" />
          </nav>
        </div>
      </div>
      <aside className="seat-rail" aria-hidden="true"><div className="rail-seat" /></aside>
    </section>
  );
}
