const audioUrl = chrome.runtime.getURL('assets/sounds/focus-complete.mp3');
const audioElement = new Audio(audioUrl);
audioElement.preload = 'auto';

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== 'OFFSCREEN_PLAY_TONE') {
    return;
  }
  playMp3();
});

function playMp3() {
  audioElement.currentTime = 0;
  const playPromise = audioElement.play();
  if (playPromise?.catch) {
    playPromise.catch((error) => {
      console.debug('FocusGuard offscreen audio blocked', error);
    });
  }
}

