// WLED monitor: needs the JavaScript Scripting add-on
const { rules, triggers, items, things } = require('openhab');

const MAIN = 'WLED_MAIN';
// Followers poll every 15 s, so only judge sync once each has been re-read after a change
const SETTLE_MS = 18000;   // wait after Main changes effect (more than the follower pollTime)
const CONFIRM_MS = 4000;   // then a mismatch must last this long (more than Main's pollTime)
const WIFI_MIN = 50;       // percent
// Controllers to leave out of the sync check, e.g. 'WLED_2DTree', 'WLED_SF_Spare'
const NO_SYNC = [];

const CONTROLLERS = [
  ['WLED_MAIN', '483fda0cd348'],
  ['WLED_Test', '345f45e75478'],
  ['WLED_FF_Dining_Window', '209BA986EF28'],
  ['WLED_FF_Front_Door', 'A0B7652663A4'],
  ['WLED_FF_Garage_Door', '345F45E77140'],
  ['WLED_FF_Garage_Window', 'F8B3B73A9BA8'],
  ['WLED_FF_Kitchen', '20500D4F0698'],
  ['WLED_FF_KitchenDoor', '20500D4E0464'],
  ['WLED_FF_Office_Window', '345F45E72D08'],
  ['WLED_FF_Powder_Window', '20500D4EFB90'],
  ['WLED_Outdoor_Mailbox', 'E08CFE64FA48'],
  ['WLED_Outdoor_SpiralTree', '9451DC21EA88'],
  ['WLED_SF_Child_Window', '20500D4F08A0'],
  ['WLED_SF_Ensuite', '20500D4E24C4'],
  ['WLED_SF_Foyer_Window', '20500D4EF858'],
  ['WLED_SF_Guest_S', '20500D4DA45C'],
  ['WLED_SF_Guest_W', 'C8F09E9C8334'],
  ['WLED_SF_GuestBath', '209BA988E3C0'],
  ['WLED_SF_Master_E', '345F45E75824'],
  ['WLED_SF_Master_S1', '345F45E73228'],
  ['WLED_SF_Master_S2', '209BA9889CE8'],
  ['WLED_SF_Spare', '20500D4F16B4'],
  ['WLED_2DTree', 'A0B765257E40'],
  ['WLED_AudioReactive', '483FDA0CDE56'],
  ['WLED_Gledopto', '9451DC21EADC']
];

const mismatchSince = {};
const outOfSync = {};      // last verdict, held until there is fresh data
let lastMainFx = null;
let mainChangedAt = 0;

const text = (name) => {
  const s = items.getItem(name).state;
  return (s === 'NULL' || s === 'UNDEF') ? null : s;
};
const num = (name, unit) => {
  const q = items.getItem(name).quantityState;
  return q ? q.toUnit(unit).float : null;
};
const post = (name, value) => {
  const item = items.getItem(name);
  if (item.state !== String(value)) item.postUpdate(value);
};
const isOnline = (uid) => {
  const t = things.getThing(uid);
  return !!t && t.status === 'ONLINE';
};

const updatePeak = (p) => {
  const current = num(p + 'Current', 'A');
  const peak = num(p + 'MaxCurrent', 'A');
  if (current !== null && (peak === null || current > peak)) {
    items.getItem(p + 'MaxCurrent').postUpdate(current + ' A');
  }
};

rules.JSRule({
  name: 'WLED status monitor',
  triggers: [triggers.GenericCronTrigger('0/2 * * * * ?')],
  execute: () => {
    const now = Date.now();
    const mainOk = isOnline('wled:json:' + CONTROLLERS[0][1]);
    const mainFx = mainOk ? text(MAIN + 'Fx') : null;
    if (mainFx !== null && mainFx !== lastMainFx) {
      lastMainFx = mainFx;
      mainChangedAt = now;
    }
    const settled = now - mainChangedAt >= SETTLE_MS;
    let online = 0, checked = 0, synced = 0, weak = 0, attention = 0, total = 0;

    CONTROLLERS.forEach(([p, uid]) => {
      const up = isOnline('wled:json:' + uid);
      let status = 'OK';
      if (!up) {
        status = 'OFFLINE';
        delete mismatchSince[p];
        delete outOfSync[p];
      } else {
        online++;
        total += num(p + 'Current', 'A') || 0;
        updatePeak(p);
        const wifi = num(p + 'WifiSignal', '%');
        const isWeak = wifi !== null && wifi < WIFI_MIN;
        if (isWeak) { weak++; status = 'WIFI'; }

        if (p !== MAIN && !NO_SYNC.includes(p) && mainFx !== null) {
          checked++;
          if (text(p + 'Fx') === mainFx) {
            delete mismatchSince[p];
            delete outOfSync[p];
          } else if (settled) {
            if (!mismatchSince[p]) mismatchSince[p] = now;
            if (now - mismatchSince[p] >= CONFIRM_MS) outOfSync[p] = true;
          } else {
            delete mismatchSince[p];
          }
          if (outOfSync[p]) status = 'SYNC';
          else synced++;
        } else {
          delete mismatchSince[p];
          delete outOfSync[p];
        }
      }
      if (status !== 'OK') attention++;
      post(p + 'Status', status);
    });

    post('WLED_SummaryOnline', online + ' / ' + CONTROLLERS.length);
    post('WLED_SummarySync', mainFx === null ? 'Main unavailable' : synced + ' / ' + checked);
    post('WLED_SummaryWifi', weak);
    post('WLED_SummaryAttention', attention);
    post('WLED_SummaryCurrent', total.toFixed(2) + ' A');
  }
});

rules.JSRule({
  name: 'WLED peak current',
  triggers: [triggers.GroupStateChangeTrigger('gWLEDCurrent')],
  execute: (event) => updatePeak(event.itemName.replace(/Current$/, ''))
});

rules.JSRule({
  name: 'WLED reset peaks',
  triggers: [triggers.ItemCommandTrigger('WLED_ResetPeaks', 'ON')],
  execute: () => {
    CONTROLLERS.forEach(([p]) => {
      items.getItem(p + 'MaxCurrent').postUpdate((num(p + 'Current', 'A') || 0) + ' A');
    });
    items.getItem('WLED_ResetPeaks').postUpdate('OFF');
  }
});
