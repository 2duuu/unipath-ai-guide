import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Clock, Mail, MapPin, Phone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PublicPage } from "@/components/layout/PublicPage";
import { toast } from "@/hooks/use-toast";
import { useCopy } from "@/i18n";

const Contact = () => {
  const en = useCopy();
  const t = en.contact;
  const { hash } = useLocation();

  // "Book now" leads to the form for a session.
  useEffect(() => {
    if (hash === "#session") document.getElementById("session")?.scrollIntoView?.();
  }, [hash]);

  const [contactForm, setContactForm] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
  });

  const [appointmentForm, setAppointmentForm] = useState({
    name: "",
    email: "",
    phone: "",
    date: "",
    time: "",
    package: "",
  });

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    toast({
      title: t.messageSentTitle,
      description: t.messageSentText,
    });
    setContactForm({ name: "", email: "", subject: "", message: "" });
  };

  const handleAppointmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    toast({
      title: t.bookedTitle,
      description: t.bookedText(appointmentForm.date, appointmentForm.time),
    });
    setAppointmentForm({ name: "", email: "", phone: "", date: "", time: "", package: "" });
  };

  const ways = [
    { icon: Mail, label: t.info.email, value: "contact@unihub.ro" },
    { icon: Phone, label: t.info.phone, value: "+40 721 234 567" },
    { icon: MapPin, label: t.info.location, value: en.footer.address },
    { icon: Clock, label: t.info.hours, value: t.info.hoursValue },
  ];

  return (
    <PublicPage>
      <section className="aihead">
        <div className="in">
          <h1>{t.title}</h1>
          <p className="under">{t.subtitle}</p>
        </div>
      </section>

      <section className="list">
        <div className="in">
          <ul className="ways">
            {ways.map(({ icon: Icon, label, value }) => <li key={label}><Icon aria-hidden="true" /><b>{label}</b> {value}</li>)}
          </ul>

          <div className="forms">
            <form onSubmit={handleContactSubmit}>
            <h2>{t.messageTitle}</h2>
            <div className="two">
              <div className="fld">
                <label htmlFor="contact-name">{t.fullName}</label>
                <Input
                  id="contact-name"
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  placeholder={t.namePlaceholder}
                  required
                />
              </div>
              <div className="fld">
                <label htmlFor="contact-email">{t.email}</label>
                <Input
                  id="contact-email"
                  type="email"
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  placeholder={t.emailPlaceholder}
                  required
                />
              </div>
            </div>
            <div className="fld">
              <label htmlFor="contact-subject">{t.subject}</label>
              <Input
                id="contact-subject"
                value={contactForm.subject}
                onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                placeholder={t.subjectPlaceholder}
                required
              />
            </div>
            <div className="fld">
              <label htmlFor="contact-message">{t.message}</label>
              <Textarea
                id="contact-message"
                value={contactForm.message}
                onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                placeholder={t.messagePlaceholder}
                rows={5}
                required
              />
            </div>
            <button type="submit" className="btn blue">{t.sendMessage}</button>
          </form>

            <form id="session" onSubmit={handleAppointmentSubmit}>
            <h2>{t.appointmentTitle}</h2>
            <div className="two">
              <div className="fld">
                <label htmlFor="appointment-name">{t.fullName}</label>
                <Input
                  id="appointment-name"
                  value={appointmentForm.name}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, name: e.target.value })}
                  placeholder={t.namePlaceholder}
                  required
                />
              </div>
              <div className="fld">
                <label htmlFor="appointment-email">{t.email}</label>
                <Input
                  id="appointment-email"
                  type="email"
                  value={appointmentForm.email}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, email: e.target.value })}
                  placeholder={t.emailPlaceholder}
                  required
                />
              </div>
            </div>
            <div className="fld">
              <label htmlFor="appointment-phone">{t.phone}</label>
              <Input
                id="appointment-phone"
                type="tel"
                value={appointmentForm.phone}
                onChange={(e) => setAppointmentForm({ ...appointmentForm, phone: e.target.value })}
                placeholder="+40 7XX XXX XXX"
                required
              />
            </div>
            <div className="two">
              <div className="fld">
                <label htmlFor="appointment-date">{t.date}</label>
                <Input
                  id="appointment-date"
                  type="date"
                  value={appointmentForm.date}
                  onChange={(e) => setAppointmentForm({ ...appointmentForm, date: e.target.value })}
                  required
                />
              </div>
              <div className="fld">
                <label htmlFor="appointment-time">{t.time}</label>
                <Select
                  value={appointmentForm.time}
                  onValueChange={(value) => setAppointmentForm({ ...appointmentForm, time: value })}
                >
                  <SelectTrigger className="choice" id="appointment-time">
                    <SelectValue placeholder={t.timePlaceholder} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="09:00">09:00</SelectItem>
                    <SelectItem value="10:00">10:00</SelectItem>
                    <SelectItem value="11:00">11:00</SelectItem>
                    <SelectItem value="12:00">12:00</SelectItem>
                    <SelectItem value="14:00">14:00</SelectItem>
                    <SelectItem value="15:00">15:00</SelectItem>
                    <SelectItem value="16:00">16:00</SelectItem>
                    <SelectItem value="17:00">17:00</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="fld">
              <label htmlFor="appointment-package">{t.sessionType}</label>
              <Select
                value={appointmentForm.package}
                onValueChange={(value) => setAppointmentForm({ ...appointmentForm, package: value })}
              >
                <SelectTrigger className="choice" id="appointment-package">
                  <SelectValue placeholder={t.sessionTypePlaceholder} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="free">{t.sessionTypes.free}</SelectItem>
                  <SelectItem value="basic">{t.sessionTypes.basic}</SelectItem>
                  <SelectItem value="standard">{t.sessionTypes.standard}</SelectItem>
                  <SelectItem value="premium">{t.sessionTypes.premium}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <button type="submit" className="btn go">{t.bookSession}</button>
          </form>
          </div>
        </div>
      </section>
    </PublicPage>
  );
};

export default Contact;
