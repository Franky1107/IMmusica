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

  // State
  const [playlists, setPlaylists] = useState([]);
  const [tracks, setTracks] = useState([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState(null);
  const [selectedTrackIds, setSelectedTrackIds] = useState(new Set());
  const [filterText, setFilterText] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [pendingTransfer, setPendingTransfer] = useState(null);
  const [isLoading, setIsLoading] = useState(false); // For loading states

  // Check for pending transfers on load
  useEffect(() => {
    const savedData = localStorage.getItem("tuneTransfer_pending");
    if (savedData && session) {
      const parsed = JSON.parse(savedData);
      if (parsed.sourceProvider !== session.provider) {
        setPendingTransfer(parsed);
      }
    }
  }, [session]);

  // --- API FUNCTIONS ---
  const fetchPlaylists = async () => {
    if (!session) return;
    setIsLoading(true);
    const url =
      session.provider === "spotify"
        ? "https://api.spotify.com/v1/me/playlists"
        : "https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&maxResults=50";

    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      const data = await response.json();
      setPlaylists(data.items || []);
    } catch (e) {
      console.error(e);
    }
    setIsLoading(false);
  };

  const fetchTracks = async (playlist) => {
    setSelectedPlaylist(playlist);
    setTracks([]);
    setSelectedTrackIds(new Set());
    setIsLoading(true);

    let url = "";
    if (session.provider === "spotify") {
      url = `https://api.spotify.com/v1/playlists/${playlist.id}/tracks`;
    } else {
      url = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${playlist.id}&maxResults=50`;
    }

    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      const data = await response.json();
      setTracks(data.items || []);
    } catch (e) {
      console.error(e);
    }
    setIsLoading(false);
  };

  // --- LOGIC FUNCTIONS ---
  const toggleTrack = (id) => {
    const newSelection = new Set(selectedTrackIds);
    if (newSelection.has(id)) newSelection.delete(id);
    else newSelection.add(id);
    setSelectedTrackIds(newSelection);
  };

  const startTransfer = () => {
    const selectedData = tracks
      .filter((t) => {
        const tid = session.provider === "spotify" ? t.track?.id : t.id;
        return selectedTrackIds.has(tid);
      })
      .map((t) => {
        if (session.provider === "spotify") {
          return {
            query: `${t.track.name} ${t.track.artists[0].name}`,
            name: t.track.name,
          };
        } else {
          return { query: t.snippet.title, name: t.snippet.title };
        }
      });

    const transferPackage = {
      sourceProvider: session.provider,
      tracks: selectedData,
    };
    localStorage.setItem(
      "tuneTransfer_pending",
      JSON.stringify(transferPackage)
    );

    const target = session.provider === "spotify" ? "Google" : "Spotify";
    const confirm = window.confirm(
      `Ready to transfer! We will sign you out of ${session.provider} so you can sign in to ${target}. OK?`
    );

    if (confirm) signOut();
  };

  const executeTransfer = async () => {
    if (!pendingTransfer || !session) return;
    setStatusMsg("Starting Magic Match... This may take a moment.");
    const accessToken = session.accessToken;

    let playlistId = "";
    const playlistName = `Imported from ${pendingTransfer.sourceProvider}`;

    try {
      if (session.provider === "spotify") {
        const userReq = await fetch("https://api.spotify.com/v1/me", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        const user = await userReq.json();
        const createRes = await fetch(
          `https://api.spotify.com/v1/users/${user.id}/playlists`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ name: playlistName }),
          }
        );
        const pl = await createRes.json();
        playlistId = pl.id;
      } else {
        const createRes = await fetch(
          `https://www.googleapis.com/youtube/v3/playlists?part=snippet,status`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              snippet: { title: playlistName },
              status: { privacyStatus: "private" },
            }),
          }
        );
        const pl = await createRes.json();
        playlistId = pl.id;
      }

      let count = 0;
      for (const track of pendingTransfer.tracks) {
        setStatusMsg(
          `Matching song ${count + 1}/${pendingTransfer.tracks.length}: "${
            track.name
          }"...`
        );
        let foundId = null;

        if (session.provider === "spotify") {
          const searchRes = await fetch(
            `https://api.spotify.com/v1/search?q=${encodeURIComponent(
              track.query
            )}&type=track&limit=1`,
            {
              headers: { Authorization: `Bearer ${accessToken}` },
            }
          );
          const searchData = await searchRes.json();
          if (searchData.tracks?.items?.[0])
            foundId = searchData.tracks.items[0].uri;
        } else {
          const searchRes = await fetch(
            `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${encodeURIComponent(
              track.query
            )}&type=video&maxResults=1`,
            {
              headers: { Authorization: `Bearer ${accessToken}` },
            }
          );
          const searchData = await searchRes.json();
          if (searchData.items?.[0]) foundId = searchData.items[0].id.videoId;
        }

        if (foundId) {
          if (session.provider === "spotify") {
            await fetch(
              `https://api.spotify.com/v1/playlists/${playlistId}/tracks`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ uris: [foundId] }),
              }
            );
          } else {
            await fetch(
              `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  snippet: {
                    playlistId: playlistId,
                    resourceId: { kind: "youtube#video", videoId: foundId },
                  },
                }),
              }
            );
          }
          count++;
        }
      }

      setStatusMsg(`Done! Transferred ${count} songs successfully.`);
      localStorage.removeItem("tuneTransfer_pending");
      setPendingTransfer(null);
      fetchPlaylists();
    } catch (err) {
      console.error(err);
      setStatusMsg("Error during transfer. Check console.");
    }
  };

  const goBack = () => {
    setSelectedPlaylist(null);
    setTracks([]);
    setFilterText("");
  };

  // --- RENDER ---
  if (!session) {
    return (
      <div className="relative flex flex-col items-center justify-center min-h-screen overflow-hidden bg-black text-white">
        {/* Background Gradients */}
        <div className="absolute top-0 left-0 w-96 h-96 bg-purple-600 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob"></div>
        <div className="absolute top-0 right-0 w-96 h-96 bg-blue-600 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-2000"></div>
        <div className="absolute -bottom-32 left-20 w-96 h-96 bg-green-600 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-4000"></div>

        <div className="z-10 text-center space-y-8 p-8 bg-white/5 backdrop-blur-lg rounded-2xl border border-white/10 shadow-2xl">
          <h1 className="text-6xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-green-400 via-blue-500 to-purple-600">
            IMmusica
          </h1>
          <p className="text-xl text-gray-300 max-w-md mx-auto">
            The ultimate bridge between Spotify and YouTube. Filter, select, and
            transfer your playlists in seconds.
          </p>
          <div className="flex flex-col gap-4">
            <button
              onClick={() => signIn("spotify")}
              className="flex items-center justify-center gap-3 px-8 py-4 bg-[#1DB954] hover:bg-[#1ed760] rounded-full text-black font-bold text-lg transition-transform hover:scale-105 shadow-lg">
              <span className="text-2xl">🎧</span> Sign in with Spotify
            </button>
            <button
              onClick={() => signIn("google")}
              className="flex items-center justify-center gap-3 px-8 py-4 bg-white hover:bg-gray-100 rounded-full text-black font-bold text-lg transition-transform hover:scale-105 shadow-lg">
              <span className="text-2xl">📺</span> Sign in with YouTube
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 to-black text-white selection:bg-purple-500 selection:text-white">
      {/* NAVBAR */}
      <nav className="sticky top-0 z-50 bg-black/50 backdrop-blur-md border-b border-white/10 px-6 py-4 flex justify-between items-center">
        <div
          className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-green-400 to-blue-500 cursor-pointer"
          onClick={goBack}>
          IMmusica
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right hidden md:block">
            <p className="text-sm font-bold">{session.user.name}</p>
            <p className="text-xs text-gray-400 uppercase tracking-wider">
              {session.provider}
            </p>
          </div>
          {session.user.image ? (
            <img
              src={session.user.image}
              alt="Profile"
              className="w-10 h-10 rounded-full border-2 border-purple-500"
            />
          ) : (
            <div className="w-10 h-10 bg-purple-600 rounded-full flex items-center justify-center font-bold">
              {session.user.name?.[0]}
            </div>
          )}
          <button
            onClick={() => signOut()}
            className="bg-red-500/10 hover:bg-red-500/20 text-red-500 px-4 py-2 rounded-lg text-sm font-medium transition">
            Sign Out
          </button>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto p-6">
        {/* PENDING TRANSFER BANNER */}
        {pendingTransfer && (
          <div className="bg-gradient-to-r from-purple-900/80 to-blue-900/80 backdrop-blur-md border border-white/10 p-8 rounded-2xl mb-8 shadow-2xl animate-fade-in-down">
            <div className="flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex-1">
                <h2 className="text-2xl font-bold mb-2 flex items-center gap-2">
                  🚀 Transfer Ready
                </h2>
                <p className="text-gray-300">
                  We found{" "}
                  <span className="font-bold text-white">
                    {pendingTransfer.tracks.length} songs
                  </span>{" "}
                  from {pendingTransfer.sourceProvider}. Ready to import them
                  into your {session.provider} library?
                </p>
                {statusMsg && (
                  <div className="mt-4 bg-black/30 p-3 rounded-lg font-mono text-yellow-300 text-sm border-l-4 border-yellow-500">
                    {statusMsg}
                  </div>
                )}
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    localStorage.removeItem("tuneTransfer_pending");
                    setPendingTransfer(null);
                  }}
                  className="px-6 py-3 rounded-xl font-bold text-gray-400 hover:text-white hover:bg-white/10 transition">
                  Cancel
                </button>
                <button
                  onClick={executeTransfer}
                  className="px-8 py-3 bg-white text-blue-900 font-bold rounded-xl hover:bg-gray-100 shadow-lg transition-transform hover:scale-105">
                  Start Import
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MAIN VIEW */}
        {!pendingTransfer && selectedPlaylist ? (
          /* VIEW: TRACK LIST */
          <div className="animate-fade-in-up">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
              <button
                onClick={goBack}
                className="group flex items-center gap-2 text-gray-400 hover:text-white transition">
                <span className="p-2 bg-gray-800 rounded-full group-hover:bg-gray-700">
                  ←
                </span>
                Back to Playlists
              </button>

              <div className="flex gap-3 w-full md:w-auto">
                <input
                  type="text"
                  placeholder="🔍 Filter songs..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  className="flex-1 md:w-64 bg-gray-800/50 border border-white/10 rounded-xl px-4 py-3 focus:outline-none focus:border-purple-500 focus:bg-gray-800 transition"
                />
                <button
                  onClick={startTransfer}
                  disabled={selectedTrackIds.size === 0}
                  className={`px-6 py-3 rounded-xl font-bold shadow-lg transition-all ${
                    selectedTrackIds.size > 0
                      ? "bg-gradient-to-r from-green-400 to-emerald-600 text-black transform hover:scale-105"
                      : "bg-gray-800 text-gray-500 cursor-not-allowed"
                  }`}>
                  Transfer {selectedTrackIds.size} Songs
                </button>
              </div>
            </div>

            <div className="bg-gray-800/30 backdrop-blur-sm border border-white/5 rounded-2xl overflow-hidden shadow-xl">
              <div className="p-6 border-b border-white/5 bg-white/5">
                <h2 className="text-3xl font-bold">
                  {selectedPlaylist.name || selectedPlaylist.snippet?.title}
                </h2>
                <p className="text-gray-400 mt-1">Select songs to transfer</p>
              </div>

              {isLoading ? (
                <div className="p-10 text-center text-gray-400 animate-pulse">
                  Loading tracks...
                </div>
              ) : (
                <div className="max-h-[60vh] overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-black/20 text-gray-400 uppercase text-xs sticky top-0 backdrop-blur-md">
                      <tr>
                        <th className="p-4 w-12">#</th>
                        <th className="p-4">Title</th>
                        <th className="p-4">Artist / Channel</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {tracks
                        .filter((t) =>
                          (session.provider === "spotify"
                            ? t.track?.name
                            : t.snippet?.title
                          )
                            ?.toLowerCase()
                            .includes(filterText.toLowerCase())
                        )
                        .map((item, index) => {
                          const trackId =
                            session.provider === "spotify"
                              ? item.track?.id
                              : item.id;
                          const trackName =
                            session.provider === "spotify"
                              ? item.track?.name
                              : item.snippet?.title;
                          const artistName =
                            session.provider === "spotify"
                              ? item.track?.artists
                                  .map((a) => a.name)
                                  .join(", ")
                              : item.snippet?.videoOwnerChannelTitle;
                          const isSelected = selectedTrackIds.has(trackId);

                          return (
                            <tr
                              key={index}
                              onClick={() => toggleTrack(trackId)}
                              className={`group cursor-pointer transition-colors duration-200 ${
                                isSelected
                                  ? "bg-purple-900/30 hover:bg-purple-900/40"
                                  : "hover:bg-white/5"
                              }`}>
                              <td className="p-4">
                                <div
                                  className={`w-5 h-5 rounded border flex items-center justify-center transition ${
                                    isSelected
                                      ? "bg-green-500 border-green-500"
                                      : "border-gray-500 group-hover:border-white"
                                  }`}>
                                  {isSelected && (
                                    <span className="text-black text-xs font-bold">
                                      ✓
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td
                                className={`p-4 font-medium ${
                                  isSelected ? "text-green-400" : "text-white"
                                }`}>
                                {trackName}
                              </td>
                              <td className="p-4 text-gray-400">
                                {artistName}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          !pendingTransfer && (
            /* VIEW: PLAYLIST GRID */
            <div className="space-y-8 animate-fade-in">
              <div className="flex flex-col md:flex-row items-center justify-between gap-6 bg-gradient-to-r from-gray-800 to-gray-900 p-8 rounded-3xl border border-white/5 relative overflow-hidden">
                <div className="relative z-10">
                  <h1 className="text-4xl font-bold mb-2">My Library</h1>
                  <p className="text-gray-400">
                    Fetch your playlists from {session.provider} to start
                    transferring.
                  </p>
                </div>
                <button
                  onClick={fetchPlaylists}
                  disabled={isLoading}
                  className="relative z-10 px-8 py-4 bg-blue-600 hover:bg-blue-500 rounded-xl font-bold shadow-lg shadow-blue-900/20 transition-all transform hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed">
                  {isLoading ? "Loading..." : "Load Playlists"}
                </button>
                {/* Decorative Circle */}
                <div className="absolute -right-20 -top-20 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl"></div>
              </div>

              {playlists.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                  {playlists.map((playlist) => (
                    <div
                      key={playlist.id}
                      onClick={() => fetchTracks(playlist)}
                      className="group bg-gray-900/50 hover:bg-gray-800 border border-white/5 hover:border-white/20 p-4 rounded-2xl transition-all duration-300 cursor-pointer hover:-translate-y-2 hover:shadow-2xl hover:shadow-purple-900/20">
                      <div className="relative aspect-square mb-4 overflow-hidden rounded-xl bg-gray-800 shadow-inner">
                        {playlist.images?.[0]?.url ||
                        playlist.snippet?.thumbnails?.medium?.url ? (
                          <img
                            src={
                              playlist.images?.[0]?.url ||
                              playlist.snippet?.thumbnails?.medium?.url
                            }
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                          />
                        ) : (
                          <div className="flex items-center justify-center w-full h-full text-gray-600">
                            <span className="text-4xl">🎵</span>
                          </div>
                        )}
                        {/* Play Button Overlay */}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <div className="w-12 h-12 bg-green-500 rounded-full flex items-center justify-center shadow-lg transform scale-0 group-hover:scale-100 transition-transform duration-300">
                            <span className="text-black ml-1 text-xl">▶</span>
                          </div>
                        </div>
                      </div>

                      <h3 className="font-bold text-lg truncate pr-2">
                        {playlist.name || playlist.snippet?.title}
                      </h3>
                      <p className="text-sm text-gray-400 mt-1">
                        {playlist.tracks?.total
                          ? `${playlist.tracks.total} Tracks`
                          : "Playlist"}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        )}
      </main>
    </div>
  );
}
