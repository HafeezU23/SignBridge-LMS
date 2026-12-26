# EduPercept — Learn Without Barriers

> **Accessible. Inclusive. Empowered.**  
> An AI-powered accessible Learning Management System (LMS) built for **Deaf, hard of hearing, and blind learners** in Pakistan.

---

## About EduPercept

Millions of Deaf, hard of hearing, and visually impaired students in Pakistan face severe barriers to quality education because most recorded lectures, course notes, and online platforms are not designed for accessibility. Manual captioning and human sign-language interpretation are expensive and rarely available at scale.

**EduPercept** closes this gap with a **"upload once, learn accessibly"** workflow:

1. A teacher uploads a regular lesson video or course document once.
2. EduPercept automatically generates **synchronized live captions**, animates a **3D Pakistan Sign Language (PSL) signing avatar** beside the video, enables **read-aloud audio** for documents, and provides a **multilingual AI voice & chat assistant** (English, Urdu, and Roman Urdu).
3. Learning stays **free for students**, empowering independent study without relying on constant one-on-one assistance.

---

## How EduPercept Helps Learners & Institutions

| Who We Help | How EduPercept Makes a Difference |
| --- | --- |
| **Deaf & Hard of Hearing Students** | Synchronized full-sentence live captions paired with a smooth 60fps 3D anime avatar performing **Pakistan Sign Language (PSL)** signs (3,100+ PSL signs + dynamic fingerspelling paced to speech gaps). |
| **Blind & Visually Impaired Students** | Interactive PDF/document read-aloud, keyboard-friendly navigation, and a hands-free **AI Voice & Chat Assistant** supporting English, Urdu, and Roman Urdu. |
| **Teachers & Special-Education Schools** | Upload regular lessons without any special equipment; record or upload custom sign clips (converted locally via MediaPipe into privacy-preserving 3D avatar motion) to expand the sign library. |
| **Institutions & Donors** | Automated progress tracking, integrated calendars, verifiable course certificates, and drastically lower accessibility costs compared to manual captioning and interpretation. |

---

## Key Features

- **Synchronized 3D PSL Signing Avatar:** 60fps Three.js / VRM 3D avatar driven by a 3,100+ sign Pakistan Sign Language library with dynamic pause-aware fingerspelling.
- **Automated Live Captions & Transcripts:** Frame-aligned speech-to-text captions generated automatically from uploaded lesson videos.
- **Custom Teacher Sign Contributions:** Teachers can record or upload pre-recorded clips for domain-specific words; only skeleton movement landmarks are extracted locally and rendered through the 3D avatar.
- **AI Voice & Chat Assistant:** Ask questions about lessons in **English, Urdu, or Roman Urdu** by voice or text (student-side).
- **Interactive Document Read-Aloud:** Accessible reading support for PDFs and course materials.
- **Protected Desktop Learning Environment:** Dedicated Electron desktop app for students and teachers with watermarked lesson playback, progress tracking, calendar reminders, and automatic verifiable certificates.
- **Admin Portal:** Full management of users, courses, sign packs, and teacher-submitted sign reviews.

---

## Aligned UN Sustainable Development Goals (SDGs)

- **SDG 4 — Quality Education:** Ensuring inclusive and equitable quality education for learners with hearing and visual disabilities.
- **SDG 9 — Industry, Innovation, and Infrastructure:** Using AI, speech-to-text, MediaPipe, and 3D avatar rendering to build scalable assistive education infrastructure.
- **SDG 10 — Reduced Inequalities:** Removing language, sensory, and financial barriers so every learner has equal access to knowledge.

---

## Project Architecture

EduPercept is organized into 5 modular apps:

| Folder | Role | Default Local Port |
| --- | --- | --- |
| `backend/` | Express + MongoDB + background media/caption/PSL timeline worker | `http://localhost:5000` |
| `admin/` | Next.js Admin Web Portal (users, courses, PSL sign library & review) | `http://localhost:3001` |
| `student/` | Next.js Student Portal (loaded inside Desktop App) | `http://localhost:3002` |
| `teacher/` | Next.js Teacher Portal (loaded inside Desktop App) | `http://localhost:3003` |
| `desktop/` | Electron + Vite Desktop App (hosts Student & Teacher portals securely) | `http://localhost:5173` |

### Tech Stack
- **Frontend & Desktop:** Next.js 16, React, TypeScript, Electron, Vite, Three.js (`@pixiv/three-vrm`), MediaPipe
- **Backend & AI:** Node.js, Express, MongoDB (Mongoose), Cloudflare R2, Groq Whisper (STT), Gemini API

---

## Running Locally

1. Configure `.env` / `.env.local` in `backend/`, `admin/`, `student/`, `teacher/`, and `desktop/`.
2. Install dependencies (`npm install`) in each folder.
3. Start the services:
   ```bash
   # 1. Backend API (port 5000)
   cd backend && npm run dev

   # 2. Admin Portal (port 3001 — open in browser)
   cd admin && npm run dev

   # 3. Student Portal (port 3002)
   cd student && npm run dev

   # 4. Teacher Portal (port 3003)
   cd teacher && npm run dev

   # 5. Desktop App (opens Student/Teacher portal window)
   cd desktop && npm run dev
   ```

---

## Team — Group 03 (Superior University, Lahore)

Developed under the **Social Entrepreneurship Program (SEP)** — Department of Computer Science, Faculty of Computing & Information Technology, Superior University, Lahore (Session 2023–2027).

- **Project Lead:** Hafeez Ullah Khan
- **Team Members:** Ahmad Naseem, Salman, Yusra, Sibgha Aqeel, Bushra Aqeel, Ayesha Rehman, M. Touseef, Abdullah, Habiba Naz, Fasih
- **Facilitator:** Dr. Usman Sadiq

---

## Contribute & Partner With Us

We welcome **special-education institutions, PSL interpreters, NGOs, CSR partners, and open-source contributors** who want to help expand Pakistan Sign Language coverage and bring accessible learning to more students.

*Learn Without Barriers — Accessible. Inclusive. Empowered.*
