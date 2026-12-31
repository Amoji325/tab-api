import { useEffect, useState, useSyncExternalStore } from 'react';
import { activity } from './api';
import { GroupPage } from './components/GroupPage';
import { Home } from './components/Home';
import { NewGroup } from './components/NewGroup';
import { savedGroups, saveGroup } from './saved';

// Pages live after the # in the address:
//   #/            home
//   #/new         start a group
//   #/g/12        a group this browser already knows
//   #/g/12/TOKEN  a shared link; the token is saved, then dropped from the address
function useRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => { setHash(location.hash); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return hash.replace(/^#\/?/, '').split('/');
}

export function App() {
  const [page, id, token] = useRoute();
  const waking = useSyncExternalStore(activity.subscribe, activity.isSlow);

  useEffect(() => {
    if (page === 'g' && id && token) {
      saveGroup({ id: Number(id), name: 'Shared group', token });
      location.replace(`#/g/${id}`);
    }
  }, [page, id, token]);

  let content = <Home />;
  if (page === 'new') content = <NewGroup />;
  if (page === 'g' && id && !token) {
    const saved = savedGroups().find((g) => g.id === Number(id));
    content = saved ? <GroupPage key={saved.id} saved={saved} /> : <UnknownGroup />;
  }
  return (
    <>
      {content}
      {waking && (
        <p className="toast" role="status">
          Waking up the server. It sleeps when nobody is using it, so this can take a minute.
        </p>
      )}
    </>
  );
}

function UnknownGroup() {
  return (
    <main className="narrow">
      <h1>This group isn't on this device</h1>
      <p>Ask someone in the group for its share link, or start a new one.</p>
      <p><a className="button" href="#/">Go to the home page</a></p>
    </main>
  );
}
