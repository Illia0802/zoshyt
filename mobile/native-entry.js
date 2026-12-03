/* Міст до Android: збереження файлів у кеш застосунку і системне «Поділитися» */
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function toBase64(blob) {
  return new Promise(function (resolve, reject) {
    var fr = new FileReader();
    fr.onload = function () { resolve(String(fr.result).split(',')[1] || ''); };
    fr.onerror = function () { reject(fr.error || new Error('read')); };
    fr.readAsDataURL(blob);
  });
}

async function save(blob, name) {
  try {
    var data = await toBase64(blob);
    var w = await Filesystem.writeFile({ path: name, data: data, directory: Directory.Cache, recursive: true });
    await Share.share({ title: name, text: name, files: [w.uri], dialogTitle: 'Зберегти файл' });
    return true;
  } catch (e) {
    console.warn('native save:', e && (e.message || e));
    throw e;
  }
}

window.NB = window.NB || {};
window.NB.native = { save: save, platform: Capacitor.getPlatform(), version: '1.0.0' };
