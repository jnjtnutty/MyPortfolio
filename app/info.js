import Image from "next/image";
import "./info.css";

const experience = [
  ["Arise by Infinitas", "Android Developer", "Feb 2024 to present"],
  ["Hiveground", "Android Developer", "Jan 2022 to Feb 2024"],
  ["Institute of Field Robotics (FIBO)", "Android Developer", "Jan to Dec 2021"],
  ["Yannix", "Software Engineer", "Jun to Oct 2020"],
  ["Kanazawa University", "Internship", "Jun to Jul 2019"],
];

const interests = [
  ["Dog", "dog", "Pattaraporn’s husky"],
  ["Ice skate", "ice-skate", "Pattaraporn on the ice"],
  ["Boba tea", "boba-tea", "Pattaraporn holding her boba tea"],
];

export default function Info() {
  return (
    <section className="info" aria-labelledby="info">
      <h2 id="info" tabIndex={-1}>Info</h2>
      <div className="info-profile">
        <Image src="/info/portrait.webp" width={640} height={800} sizes="(min-width: 800px) 32vw, 94vw" alt="Pattaraporn in a cap by a waterfall" />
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
                <Image src={`/info/${file}.webp`} width={420} height={420} sizes="(min-width: 1000px) 15vw, 30vw" alt={alt} />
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
        </nav>
      </div>
    </section>
  );
}
