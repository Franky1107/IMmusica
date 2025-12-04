# 🎵 IMmusica (TuneTransfer)

A full-stack web application that allows users to transfer music playlists between **Spotify** and **YouTube** (and vice versa). 

This project solves the "locked ecosystem" problem by allowing users to filter their library by genre or name and migrate specific songs to a different platform using a "Smart Match" algorithm.

## 🚀 Features

- **Dual OAuth Authentication:** Secure login with both Spotify and Google (YouTube) accounts simultaneously.
- **Playlist Manager:** Fetch and view user playlists from both platforms.
- **Smart Filter:** Search and filter songs within a playlist before transferring.
- **Cross-Platform Migration:** - Select specific tracks from Spotify and import them to YouTube.
  - Automatically matches songs using metadata (Artist + Title) search.
  - Creates a new "Imported" playlist on the destination platform.
- **State Persistence:** Handles user sessions and data "handoff" between platform logins using local storage.

## 🛠️ Tech Stack

- **Framework:** [Next.js 14](https://nextjs.org/) (App Router)
- **Styling:** Tailwind CSS
- **Authentication:** NextAuth.js (OAuth 2.0)
- **APIs:** - Spotify Web API
  - YouTube Data API v3

## ⚙️ Getting Started

### Prerequisites
- Node.js installed
- Spotify Developer Account (Client ID & Secret)
- Google Cloud Console Project (Client ID & Secret)

### Installation

1. **Clone the repo**
   ```bash
   git clone [https://github.com/yourusername/tune-transfer.git](https://github.com/yourusername/tune-transfer.git)
   cd tune-transfer