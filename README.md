# job-tracker

> A lightweight, browser‑based tool for tracking job applications, interview pipelines, and hiring workflow.  
> Keep all your applications, notes, and status changes in one place – completely offline, with data stored in `localStorage`.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![GitHub stars](https://img.shields.io/github/stars/sshivabhandarimandabya/job-tracker?style=social)](https://github.com/sshivabhandarimandabya/job-tracker/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/sshivabhandarimandabya/job-tracker?style=social)](https://github.com/sshivabhandarimandabya/job-tracker/forks)

---

## 📖 Table of Contents
- [Project overview](#-project-overview)
- [Key features](#-key-features)
- [Tech stack](#-tech-stack)
- [Getting started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Running locally](#running-locally)
- [Usage](#-usage)
  - [Adding a new application](#adding-a-new-application)
  - [Editing / deleting](#editing--deleting)
  - [Period modes (weekly / fortnightly / monthly)](#period-modes-weekly--fortnightly--monthly)
  - [Exporting data](#exporting-data)
- [Data storage](#-data-storage)
- [Browser & Accessibility](#-browser--accessibility)
- [Available scripts](#-available-scripts)
- [Contributing](#-contributing)
- [License](#-license)

---

## 📦 Project overview
`job-tracker` is a **self‑contained single‑page application** that helps job seekers manage their application pipeline without needing a backend or database.  
All data (applications, dates, notes, statuses, attached files) lives in the browser’s `localStorage`, so you can use it offline and your data never leaves your machine.

The UI is responsive (mobile‑first), accessible (ARIA labels, focus‑visible outlines, reduced‑motion support), and built with **vanilla JavaScript**, **HTML5**, and **CSS3** – no framework or build step is required to run it, though a simple dev server is provided for hot‑module replacement.

---

## ✨ Key features
| Feature | Description |
|---------|-------------|
| **Application CRUD** | Add, edit, and delete job applications. |
| **Status pipeline** | Track progress with customizable statuses (e.g., Applied, Screening, Interview, Offer, Rejected). |
| **Date & time tracking** | Record applied date, last‑contact date, and expected follow‑up. |
| **Notes & attachments** | Free‑form notes per application; optional file upload (resume, job description). |
| **Period modes** | Switch between *Weekly*, *Fortnightly*, and *Monthly* views to see totals and averages. |
| **Summary card** | Grand total of applications, average per time‑period, and warning notices for stale entries. |
| **Export** | Copy to clipboard, download as `.txt` (human‑readable report), or generate a WhatsApp‑ready text block. |
| **Clear all** | Confirmation dialog to wipe every saved application. |
| **Import/Restore** | Re‑import previously exported `.txt` or JSON files. |
| **Keyboard shortcut** | `Ctrl / Cmd + K` opens the “Add application” modal. |
| **Responsive design** | Works from 320 px mobile screens up to 1440 px desktop. |
| **Accessibility** | Skip link, `aria‑live` regions, focus‑visible outlines, `prefers-reduced-motion` support. |
| **No external dependencies** | Pure HTML/CSS/JS, Google‑fonts only. |

---

## 🛠️ Tech stack
- **HTML5** – semantic markup, native form controls, `<dialog>` for modals  
- **CSS3** – CSS custom properties (`:root`), responsive grid (CSS Grid/Flexbox), `prefers-reduced-motion` queries  
- **Vanilla JavaScript** (ES2024) – IIFE module pattern, `localStorage` API, time‑math utilities, toast notifications  
- **Fonts** – `Archivo` (UI) & `DM Mono` (monospace) from [Google Fonts](https://fonts.google.com)  
- **Optional dev tools** – `http-server` (or `live-server`) for local development; no build pipeline required  

---

## 🚀 Getting started

### Prerequisites
- A modern web browser (Chrome, Firefox, Safari, Edge).  
- Optional: `npx http-server` (or any static‑file server) if you want hot‑reload.

### Installation
1. **Clone the repo**  
   ```bash
   git clone https://github.com/sshivabhandarimandabya/job-tracker.git
   cd job-tracker
   ```
2. **Serve the files** (optional but recommended)  
   ```bash
   npx http-server -c-1   # serves at http://127.0.0.1:8080
   ```
   Or simply open `index.html` directly from the file system.

3. **Start using the app** – open `http://localhost:8080` (or `file:///…/index.html`) and begin adding your first job application.

### Running tests / linting (if you add them)
The repo currently contains no test suite or linter, but you can add any you prefer (e.g., `eslint`, `jest`) – the source is deliberately framework‑free.

---

##   usage

### Adding a new application
1. Click the **“Add application”** button (or press `Ctrl / Cmd + K`).  
2. Fill in the required fields:  
   - **Company**  
   - **Role / Position**  
   - **Applied date** (date picker)  
   - **Status** (select from the pipeline)  
   - **Source** (e.g., LinkedIn, Indeed, referral) – optional  
3. (Optional) Add notes, upload a resume PDF, or paste the job description.  
4. Press **Save** – the entry is persisted instantly in `localStorage`.

### Editing / deleting
- Click the **pencil icon** on any row to edit; changes are saved automatically.  
- Click the **trash icon** to delete a single application.  
- Use the **“Clear all”** dialog (top‑right pill) to wipe the entire pipeline.

### Period modes (weekly / fortnightly / monthly)
- Use the **mode-switch** at the top‑right of the header to toggle between weekly, fortnightly, and monthly views.  
- The summary card, statistics, and export format adjust automatically to the selected period.

### Exporting data
- **Copy to clipboard** – copies a formatted text report.  
- **Download TXT** – creates `job-tracker_YYYYMMDD.txt` with full application details.  
- **WhatsApp format** – generates a plain‑text block ready to paste into a chat (includes dates, statuses, and notes).  

---

## 💾 Data storage
- All applications are stored under the key `job-tracker-v1` in the browser’s `localStorage`.  
- The storage format version is bumped when the data schema changes (currently `v1`).  
- Export/import functions allow you to move data between browsers or keep a backup.  
- **Important:** Browsers that block third‑party storage or are used in Incognito/Private mode will lose data on session close.

---

## 🌐 Browser & Accessibility
| Feature | Support |
|---------|---------|
| Chrome / Edge (latest) | ✅ |
| Firefox (latest) | ✅ |
| Safari (latest) | ✅ |
| Mobile browsers (iOS Safari, Android Chrome) | ✅ (responsive) |
| `prefers-reduced-motion` | All CSS animations/transitions are disabled. |
| Screen readers | Semantic HTML, ARIA labels on buttons, live regions for toast messages. |
| Keyboard navigation | Full navigation via Tab, `Enter` to activate, `Esc` to close dialogs. |

---

## 📜 Available scripts
| Script | Description |
|--------|-------------|
| `npm test` *(to be added)* | Run the test suite (currently none). |
| `npm run lint` *(to be added)* | Lint JavaScript/HTML files. |
| `npx http-server` | Simple dev server for local testing. |
| `npx serve` | Serves the `dist/` folder if you decide to build one. |

*If you later add a build step (e.g., Vite, Webpack), you can add the corresponding npm scripts here.*

---

## 🤝 Contributing
1. **Fork** the repository.  
2. Create a new branch (`git checkout -b feature/foo`).  
3. Make your changes.  
4. Commit (`git commit -m 'Add foo'`).  
5. Push to your fork (`git push origin feature/foo`).  
6. Open a **Pull Request** against the `main` branch of the original repo.  

**Guidelines**
- Keep the code vanilla JavaScript – no new framework dependencies unless justified.  
- Follow the existing coding style (2‑space indentation, camelCase for functions, `const`/`let` over `var`).  
- Add accessible ARIA attributes for any new interactive element.  
- Update the README.md if you add or change features.  

---

## 📄 License
This project is licensed under the **MIT License** – see the [`LICENSE`](LICENSE) file for details.

---

### 🙋‍♀️ Questions / Feedback
- Open an **issue** on GitHub for bugs or feature requests.  
- Drop a **discussion** if you want to chat about the product direction.  

---  

**Happy job hunting!** 🎉  

*Built with ❤️ by **Shiva Bhandarimandabya**.*
