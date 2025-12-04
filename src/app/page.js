"use client";

import { signIn, signOut, useSession, SessionProvider } from "next-auth/react";
import { useState, useEffect } from "react";

export default function Home() {
  return (
    <SessionProvider>
      <MainContent />
    </SessionProvider>
  );
}

function MainContent() {
  const { data: session } = useSession();
  
  // Standard State
  const [playlists, setPlaylists] = useState([]);
  const [tracks, setTracks] = useState([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [selectedTrackIds, setSelectedTrackIds] = useState(new Set()); 
  const [filterText, setFilterText] = useState("");
  const [statusMsg, setStatusMsg] = useState(""); // User feedback

  // Transfer State
  const [pendingTransfer, setPendingTransfer] = useState(null);

  // --- ON LOAD: CHECK FOR PENDING TRANSFERS ---
  useEffect(() => {
    const savedData = localStorage.getItem("tuneTransfer_pending");
    if (savedData && session) {
      const parsed = JSON.parse(savedData);
      // Only show if we are on the destination platform
      if (parsed.sourceProvider !== session.provider) {
        setPendingTransfer(parsed);
      }
    }
  }, [session]);

  // --- 1. FETCH PLAYLISTS ---
  const fetchPlaylists = async () => {
    if (!session) return;
    const url = session.provider === "spotify" 
      ? "https://api.spotify.com/v1/me/playlists"
      : "https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=50";

    try {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${session.accessToken}` } });
      const data = await response.json();
      setPlaylists(data.items || []);
    } catch (e) { console.error(e); }
  };

  // --- 2. FETCH TRACKS ---
  const fetchTracks = async (playlist) => {
    setSelectedPlaylist(playlist);
    setTracks([]);
    setSelectedTrackIds(new Set()); 

    let url = "";
    if (session.provider === "spotify") {
      url = `https://api.spotify.com/v1/playlists/${playlist.id}/tracks`;
    } else {
      url = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${playlist.id}&maxResults=50`;
    }

    try {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${session.accessToken}` } });
      const data = await response.json();
      setTracks(data.items || []);
    } catch (e) { console.error(e); }
  };

  // --- 3. SELECTION LOGIC ---
  const toggleTrack = (id) => {
    const newSelection = new Set(selectedTrackIds);
    if (newSelection.has(id)) newSelection.delete(id);
    else newSelection.add(id);
    setSelectedTrackIds(newSelection);
  };

  // --- 4. INITIATE TRANSFER (THE HANDOFF) ---
  const startTransfer = () => {
    // 1. Collect Metadata (Artist + Title)
    const selectedData = tracks
      .filter(t => {
        const tid = session.provider === "spotify" ? t.track?.id : t.id;
        return selectedTrackIds.has(tid);
      })
      .map(t => {
        if (session.provider === "spotify") {
          return { query: `${t.track.name} ${t.track.artists[0].name}`, name: t.track.name };
        } else {
          return { query: t.snippet.title, name: t.snippet.title };
        }
      });

    // 2. Save to Browser Memory
    const transferPackage = {
      sourceProvider: session.provider,
      tracks: selectedData
    };
    localStorage.setItem("tuneTransfer_pending", JSON.stringify(transferPackage));

    // 3. Logout so user can switch accounts
    const target = session.provider === "spotify" ? "Google" : "Spotify";
    const confirm = window.confirm(`Ready to transfer! We will sign you out of ${session.provider} so you can sign in to ${target}. OK?`);
    
    if (confirm) signOut();
  };

  // --- 5. EXECUTE TRANSFER (THE MATCHING ALGORITHM) ---
  const executeTransfer = async () => {
    if (!pendingTransfer || !session) return;
    setStatusMsg("Starting Magic Match... This may take a moment.");

    const accessToken = session.accessToken;
    const newTrackIds = [];

    // A. Create New Playlist
    let playlistId = "";
    const playlistName = `Imported from ${pendingTransfer.sourceProvider}`;

    try {
      if (session.provider === "spotify") {
        // Create Spotify Playlist
        const userReq = await fetch("https://api.spotify.com/v1/me", { headers: { Authorization: `Bearer ${accessToken}` }});
        const user = await userReq.json();
        const createRes = await fetch(`https://api.spotify.com/v1/users/${user.id}/playlists`, {
          method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ name: playlistName })
        });
        const pl = await createRes.json();
        playlistId = pl.id;

      } else {
        // Create YouTube Playlist
        const createRes = await fetch(`https://www.googleapis.com/youtube/v3/playlists?part=snippet,status`, {
          method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ snippet: { title: playlistName }, status: { privacyStatus: "private" } })
        });
        const pl = await createRes.json();
        playlistId = pl.id;
      }

      // B. Loop, Search, and Match
      let count = 0;
      for (const track of pendingTransfer.tracks) {
        setStatusMsg(`Matching song ${count + 1}/${pendingTransfer.tracks.length}: "${track.name}"...`);
        
        let foundId = null;

        if (session.provider === "spotify") {
          // SEARCH SPOTIFY
          const searchRes = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(track.query)}&type=track&limit=1`, {
            headers: { Authorization: `Bearer ${accessToken}` }
          });
          const searchData = await searchRes.json();
          if (searchData.tracks?.items?.[0]) {
            foundId = searchData.tracks.items[0].uri; // "spotify:track:..."
          }
        } else {
          // SEARCH YOUTUBE
          const searchRes = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(track.query)}&type=video&maxResults=1`, {
            headers: { Authorization: `Bearer ${accessToken}` }
          });
          const searchData = await searchRes.json();
          if (searchData.items?.[0]) {
            foundId = searchData.items[0].id.videoId;
          }
        }

        if (foundId) {
          // C. Add to Playlist
          if (session.provider === "spotify") {
             await fetch(`https://api.spotify.com/v1/playlists/${playlistId}/tracks`, {
              method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
              body: JSON.stringify({ uris: [foundId] })
            });
          } else {
             await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=snippet`, {
                method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
                body: JSON.stringify({ snippet: { playlistId: playlistId, resourceId: { kind: "youtube#video", videoId: foundId } } })
            });
          }
          count++;
        }
      }

      setStatusMsg(`Done! Transferred ${count} songs successfully.`);
      localStorage.removeItem("tuneTransfer_pending");
      setPendingTransfer(null);
      fetchPlaylists(); // Refresh view

    } catch (err) {
      console.error(err);
      setStatusMsg("Error during transfer. Check console.");
    }
  };

  const goBack = () => { setSelectedPlaylist(null); setTracks([]); setFilterText(""); };

  // --- RENDER ---
  if (session) {
    return (
      <div className="flex flex-col items-center min-h-screen bg-gray-900 text-white p-10">
        <div className="w-full max-w-5xl flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold truncate">TuneTransfer</h1>
          <button onClick={() => signOut()} className="text-red-400 border border-red-500 px-4 py-1 rounded-full text-sm">Sign Out</button>
        </div>

        {/* PENDING TRANSFER ALERT */}
        {pendingTransfer && (
          <div className="w-full max-w-5xl bg-gradient-to-r from-purple-600 to-blue-600 p-6 rounded-xl mb-8 flex flex-col md:flex-row items-center justify-between shadow-lg animate-pulse">
            <div>
              <h2 className="text-xl font-bold">🚀 Transfer In Progress</h2>
              <p>We found {pendingTransfer.tracks.length} songs from {pendingTransfer.sourceProvider}. Ready to import to {session.provider}?</p>
              {statusMsg && <p className="mt-2 font-mono text-yellow-300">{statusMsg}</p>}
            </div>
            <div className="flex gap-4 mt-4 md:mt-0">
              <button onClick={() => { localStorage.removeItem("tuneTransfer_pending"); setPendingTransfer(null); }} className="px-4 py-2 bg-gray-800 rounded-lg hover:bg-gray-700">Cancel</button>
              <button onClick={executeTransfer} className="px-6 py-2 bg-white text-blue-600 font-bold rounded-lg hover:bg-gray-100 shadow-md">Start Import</button>
            </div>
          </div>
        )}

        {/* NORMAL VIEW LOGIC (Same as before) */}
        {!pendingTransfer && selectedPlaylist ? (
          <div className="w-full max-w-5xl">
            <div className="flex justify-between items-center mb-6">
              <button onClick={goBack} className="text-gray-400 hover:text-white flex items-center gap-2">← Back</button>
              <button onClick={startTransfer} disabled={selectedTrackIds.size === 0} className={`px-6 py-2 rounded-full font-bold transition ${selectedTrackIds.size > 0 ? 'bg-purple-500 hover:bg-purple-400 text-white' : 'bg-gray-700 text-gray-500'}`}>
                Transfer {selectedTrackIds.size} Songs
              </button>
            </div>
            
            <input type="text" placeholder="🔍 Filter by name..." value={filterText} onChange={(e) => setFilterText(e.target.value)} className="w-full p-4 bg-gray-800 text-white rounded-lg mb-4 border border-gray-700 outline-none"/>
            
            <div className="bg-gray-800 rounded-xl p-2">
              <ul className="divide-y divide-gray-700">
                  {tracks.filter(t => (session.provider === "spotify" ? t.track?.name : t.snippet?.title)?.toLowerCase().includes(filterText.toLowerCase())).map((item, index) => {
                      const trackId = session.provider === "spotify" ? item.track?.id : item.id;
                      const trackName = session.provider === "spotify" ? item.track?.name : item.snippet?.title;
                      return (
                        <li key={index} onClick={() => toggleTrack(trackId)} className={`flex items-center p-3 hover:bg-gray-700 cursor-pointer ${selectedTrackIds.has(trackId) ? 'bg-gray-700/50' : ''}`}>
                          <div className={`w-5 h-5 rounded-full border mr-4 flex items-center justify-center ${selectedTrackIds.has(trackId) ? 'bg-green-500 border-green-500' : 'border-gray-500'}`}>
                            {selectedTrackIds.has(trackId) && <span className="text-black text-xs">✓</span>}
                          </div>
                          <p className={`font-bold truncate ${selectedTrackIds.has(trackId) ? 'text-green-400' : 'text-white'}`}>{trackName}</p>
                        </li>
                      );
                  })}
              </ul>
            </div>
          </div>
        ) : !pendingTransfer && (
          <>
            <button onClick={fetchPlaylists} className="mb-8 px-6 py-3 bg-blue-600 rounded-full hover:bg-blue-700 font-bold shadow-lg">Load Playlists</button>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-5xl">
              {playlists.map((playlist) => (
                <div key={playlist.id} onClick={() => fetchTracks(playlist)} className="bg-gray-800 p-4 rounded-xl hover:bg-gray-700 transition cursor-pointer border border-gray-700 hover:border-blue-500 shadow-md">
                   {playlist.images?.[0]?.url || playlist.snippet?.thumbnails?.medium?.url ? (
                    <img src={playlist.images?.[0]?.url || playlist.snippet?.thumbnails?.medium?.url} className="w-full h-48 object-cover rounded-md mb-4" />
                  ) : <div className="w-full h-48 bg-gray-600 rounded-md mb-4"></div>}
                  <h3 className="font-bold truncate">{playlist.name || playlist.snippet?.title}</h3>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  // Not Logged In View
  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-black text-white">
      <h1 className="text-5xl font-bold mb-10 text-transparent bg-clip-text bg-gradient-to-r from-green-400 to-blue-500">TuneTransfer</h1>
      <div className="space-y-4">
        <button onClick={() => signIn("spotify")} className="px-8 py-4 bg-green-500 rounded-full text-black font-bold">Sign in with Spotify</button>
        <button onClick={() => signIn("google")} className="px-8 py-4 bg-white rounded-full text-black font-bold">Sign in with YouTube</button>
      </div>
    </div>
  );
}