const React = require('react');
const { createRoot } = require('react-dom/client');
const App = require('./App');
const { generateOutputsFromState, parseRoutePathname } = require('./utils/shareState');
const { decodeTokenToState } = require('./utils/urlCodec');

const e = React.createElement;

const RawOutputView = ({ route }) => {
  const [content, setContent] = React.useState('Decoding layout...');
  const [error, setError] = React.useState(null);

  React.useEffect(() => {
    let cancelled = false;
    decodeTokenToState(route.token)
      .then(state => {
        if (cancelled) return;
        const { xkbSnippet, remapsLua } = generateOutputsFromState(state);
        setContent(route.type === 'xkb' ? xkbSnippet : remapsLua);
      })
      .catch(err => {
        if (cancelled) return;
        setError(`Invalid layout URL: ${err.message}`);
      });

    return () => {
      cancelled = true;
    };
  }, [route.token, route.type]);

  return e('pre', { className: 'raw-output' }, error || content);
};

const route = parseRoutePathname(window.location.pathname);
const root = createRoot(document.getElementById('root'));

if ((route.type === 'xkb' || route.type === 'lua') && route.token) {
  root.render(e(RawOutputView, { route }));
} else {
  root.render(e(App, { initialRouteToken: route.type === 'ui' ? route.token : null }));
}
