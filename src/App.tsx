import { Flex } from "@radix-ui/themes";
import { Routes, Route, Navigate, useLocation } from "react-router";
import { Header } from "./components/Header";
import { Putzopticon } from "./pages/putzopticon/Putzopticon";
import { Putz360 } from "./pages/Putz360";
import { ShitMyDadSays } from "./pages/ShitMyDadSays";
import { Classrooms } from "./pages/Classrooms";
import { Bathrooms } from "./pages/Bathrooms";
import { DJs } from "./pages/DJs";
import { MovieMonday } from "./pages/MovieMonday";
import { Cameras } from "./pages/Cameras";
import { AuthedHome } from "./pages/AuthedHome";
import { Unauthorized } from "./pages/Unauthorized";
import { AdminPanel } from "./pages/AdminPanel";
import { memo } from "react";
import { CenterSpinner } from "./utils/spinner";
import { useAuthStatus } from "./utils/useAuthStatus";

function LegacyCameraRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/cameras", search, hash }} replace />;
}

const App = memo(() => {
  const { user, isAuthLoading, isUserReady } = useAuthStatus();

  return (
    <Flex direction="column" width="100%" height="100dvh">
      <Header />

      <Flex direction="column" width="100%" height="100%" overflowY="auto">
        {isAuthLoading ? (
          <CenterSpinner />
        ) : isUserReady ? (
          user!.affiliation === "PUTZ" ? (
            <Routes>
              <Route path="/" element={<AuthedHome />} />
              <Route path="/putzopticon" element={<Putzopticon />} />
              {/* Old links: the map view's own URL, and Assassins (retired). */}
              <Route path="/putzopticon/map" element={<Navigate to="/putzopticon" replace />} />
              <Route path="/assassins" element={<Navigate to="/putzopticon" replace />} />
              <Route path="/putz360" element={<Putz360 />} />
              <Route path="/smds" element={<ShitMyDadSays />} />
              <Route path="/classrooms" element={<Classrooms />} />
              <Route path="/bathrooms" element={<Bathrooms />} />
              <Route path="/cameras" element={<Cameras />} />
              <Route path="/kitchen-cameras" element={<LegacyCameraRedirect />} />
              <Route path="/djs" element={<DJs />} />
              {user!.isAdmin && <Route path="/adminpanel" element={<AdminPanel />} />}
              <Route path="/movies" element={<MovieMonday />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          ) : (
            // Signed in, not putz:
            <Routes>
              <Route path="/" element={<AuthedHome />} />
              <Route path="/classrooms" element={<Classrooms />} />
              <Route path="/bathrooms" element={<Bathrooms />} />
              <Route path="/movies" element={<MovieMonday />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          )
        ) : (
          // Signed out:
          <Routes>
            <Route path="/classrooms" element={<Classrooms />} />
            <Route path="/bathrooms" element={<Bathrooms />} />
            <Route path="/movies" element={<MovieMonday />} />
            <Route path="*" element={<Unauthorized authenticated={false} />} />
          </Routes>
        )}
      </Flex>
    </Flex>
  );
});

export default App;
