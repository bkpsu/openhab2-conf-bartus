// Scene_X ON runs UI scene "scene-x". Scene_X_Store ON saves current item states into it.
const { rules, triggers, items, actions } = require('openhab');

const SCENES = ['Evening', 'Night', 'Morning', 'Work', 'Bedtime'];
const URL = 'http://localhost:8080/rest/rules/';
const TOKEN_FILE = '/var/lib/openhab/scene_token';

const headers = () => {
  const Files = Java.type('java.nio.file.Files');
  const Paths = Java.type('java.nio.file.Paths');
  const token = String(Files.readString(Paths.get(TOKEN_FILE))).trim();
  return { Authorization: 'Bearer ' + token };
};

const store = (uid) => {
  const auth = headers();
  const response = actions.HTTP.sendHttpGetRequest(URL + uid, auth, 10000);
  if (response === null) throw new Error('Could not read ' + uid);
  const scene = JSON.parse(response);
  scene.actions
    .filter((a) => a.type === 'core.ItemCommandAction')
    .forEach((a) => {
      const state = items.getItem(a.configuration.itemName).state;
      if (state !== 'NULL' && state !== 'UNDEF') a.configuration.command = state;
    });
  const result = actions.HTTP.sendHttpPutRequest(URL + uid, 'application/json', JSON.stringify(scene), auth, 10000);
  if (result === null) throw new Error('Could not save ' + uid);
  console.info('Stored ' + uid);
};

rules.JSRule({
  name: 'Scene switches',
  id: 'scene_switches',
  triggers: SCENES.flatMap((s) => [
    triggers.ItemCommandTrigger(`Scene_${s}`, 'ON'),
    triggers.ItemCommandTrigger(`Scene_${s}_Store`, 'ON'),
  ]),
  execute: (event) => {
    const [, scene, isStore] = event.itemName.match(/^Scene_([A-Za-z]+)(_Store)?$/);
    const uid = 'scene-' + scene.toLowerCase();
    try {
      if (isStore) store(uid);
      else rules.runRule(uid);
    } finally {
      items.getItem(event.itemName).postUpdate('OFF');
    }
  },
});
