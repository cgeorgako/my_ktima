/**
 * my_ktima — λήψη αιτημάτων κωδικού και αποθήκευση σε ΙΔΙΩΤΙΚΟ repo του GitHub
 * ως CSV εισαγωγής στις Επαφές Google (contacts.google.com → Εισαγωγή).
 *
 * Script Properties (Project Settings → Script properties):
 *   GH_TOKEN   fine-grained PAT, μόνο στο repo δεδομένων, δικαίωμα Contents: Read and write
 *   GH_REPO    π.χ.  cgeorgako/my_ktima-data
 *   GH_PATH    προαιρετικό, προεπιλογή  contacts.csv
 *   GH_BRANCH  προαιρετικό, προεπιλογή  main
 *   PAGE_PASSWORD  ο κωδικός εισόδου που στέλνεται στα μέλη (ΜΟΝΟ εδώ, ποτέ στον κώδικα)
 *   OWNER_EMAIL    email που ειδοποιείται για αιτήματα εκτός μητρώου ή επαναλαμβανόμενα
 *   SITE_URL       προαιρετικό, προεπιλογή  https://cgeorgako.github.io/my_ktima/
 *   GH_MEMBERS_PATH προαιρετικό, προεπιλογή  members.csv (ένας ΑΜ ΤΕΕ ανά γραμμή, στο ίδιο repo)
 *
 * Ροή: αν ο ΑΜ ΤΕΕ υπάρχει στο members.csv ΚΑΙ δεν έχει υποβληθεί ξανά, ο κωδικός στέλνεται
 * αυτόματα στο email της αίτησης. Σε κάθε άλλη περίπτωση η αίτηση καταχωρίζεται ως
 * «Εκκρεμεί έλεγχος» και ειδοποιείται ο OWNER_EMAIL (χωρίς κωδικό στο μήνυμα).
 * Deploy: Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 */
var HEADER = ['First Name', 'Last Name', 'Organization Name', 'Organization Title',
              'Notes', 'Labels', 'E-mail 1 - Label', 'E-mail 1 - Value'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    var d = JSON.parse(e.postData.contents);
    if (d.website) return out_('ok');                       // honeypot
    var name = clean_(d.name), amtee = clean_(d.amtee), spec = clean_(d.specialty),
        seat = clean_(d.seat), email = clean_(d.email).toLowerCase();
    if (name.length < 5 || name.length > 120 || !/^[0-9]{1,8}$/.test(amtee) ||
        !spec || !seat || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return out_('invalid');

    var p = PropertiesService.getScriptProperties();
    var repo = p.getProperty('GH_REPO'), token = p.getProperty('GH_TOKEN'),
        path = p.getProperty('GH_PATH') || 'contacts.csv', branch = p.getProperty('GH_BRANCH') || 'main';
    var url = 'https://api.github.com/repos/' + repo + '/contents/' + encodeURIComponent(path);
    var headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
                    'X-GitHub-Api-Version': '2022-11-28' };

    var cur = UrlFetchApp.fetch(url + '?ref=' + branch, { headers: headers, muteHttpExceptions: true });
    var text, sha = null;
    if (cur.getResponseCode() === 200) {
      var j = JSON.parse(cur.getContentText());
      sha = j.sha;
      text = Utilities.newBlob(Utilities.base64Decode(j.content.replace(/\n/g, ''))).getDataAsString('UTF-8');
    } else if (cur.getResponseCode() === 404) {
      text = HEADER.map(csv_).join(',') + '\n';
    } else { throw new Error('GitHub GET ' + cur.getResponseCode()); }

    if (text.toLowerCase().indexOf(',' + csv_(email).toLowerCase() + '\n') !== -1 ||
        text.toLowerCase().indexOf(',' + csv_(email).toLowerCase() + '\r') !== -1) return out_('ok'); // διπλό αίτημα

    // Έλεγχος μητρώου: ο ΑΜ πρέπει να υπάρχει στη λίστα και να μην έχει ξαναϋποβληθεί
    var members = loadMembers_(repo, branch, headers, p.getProperty('GH_MEMBERS_PATH') || 'members.csv');
    var already = text.indexOf('ΑΜ ΤΕΕ: ' + amtee + ' |') !== -1;
    var autoSend = !!members[amtee] && !already && !!p.getProperty('PAGE_PASSWORD');
    var reason = !members[amtee] ? 'ο ΑΜ δεν βρέθηκε στο μητρώο'
               : already ? 'ο ΑΜ έχει ξαναϋποβληθεί' : 'δεν έχει οριστεί PAGE_PASSWORD';
    var site = p.getProperty('SITE_URL') || 'https://cgeorgako.github.io/my_ktima/';
    var owner = p.getProperty('OWNER_EMAIL');
    var mailErrText = '';
    if (autoSend) {
      try {
        MailApp.sendEmail({
          to: email, name: 'my_ktima — ΤΕΕ Ηλείας',
          subject: 'my_ktima — Κωδικός πρόσβασης',
          body: 'Αγαπητέ/ή συνάδελφε,\n\nο κωδικός πρόσβασης για το my_ktima είναι:\n\n    ' +
                p.getProperty('PAGE_PASSWORD') + '\n\nΣελίδα εισόδου: ' + site +
                '\n\nΟ κωδικός προορίζεται αποκλειστικά για τα μέλη του ΤΕΕ. Παρακαλούμε να μην κοινοποιηθεί.\n\n' +
                'Τεχνικό Γραφείο Μελετών — Προσφορά προς τα μέλη ΤΕΕ Ηλείας'
        });
        console.log('Email εστάλη προς ' + email + ' · υπόλοιπο ημερήσιας ποσόστωσης: ' + MailApp.getRemainingDailyQuota());
      } catch (mailErr) {
        mailErrText = String(mailErr);
        console.error('Αποτυχία αποστολής email: ' + mailErrText);
        autoSend = false; reason = 'αποτυχία αποστολής email';
      }
    }
    var status = autoSend ? 'Κωδικός: εστάλη αυτόματα' : 'Κωδικός: ΕΚΚΡΕΜΕΙ ΕΛΕΓΧΟΣ (' + reason + ')';
    var notes = 'ΑΜ ΤΕΕ: ' + amtee + ' | Ειδικότητα: ' + spec + ' | Έδρα: ' + seat +
                ' | Αίτημα: ' + Utilities.formatDate(new Date(), 'Europe/Athens', 'dd/MM/yyyy HH:mm') +
                ' | ' + status;
    var row = [name, '', seat, spec, notes, 'my_ktima', '* Work', email];
    if (text.slice(-1) !== '\n') text += '\n';
    text += row.map(csv_).join(',') + '\n';

    var body = { message: 'Νέο αίτημα κωδικού', branch: branch,
                 content: Utilities.base64Encode(Utilities.newBlob(text).getBytes()) };
    if (sha) body.sha = sha;
    var put = UrlFetchApp.fetch(url, { method: 'put', headers: headers, contentType: 'application/json',
                                       payload: JSON.stringify(body), muteHttpExceptions: true });
    if (put.getResponseCode() > 299) throw new Error('GitHub PUT ' + put.getResponseCode());

    // Ειδοποίηση ιδιοκτήτη για ό,τι δεν στάλθηκε αυτόματα
    if (!autoSend && owner) {
      try {
        MailApp.sendEmail(owner, 'my_ktima — Αίτημα που χρειάζεται έλεγχο',
          'Νέο αίτημα χωρίς αυτόματη αποστολή (' + reason + ').' + (mailErrText ? '\nΣφάλμα: ' + mailErrText : '') +
          '\n\nΟνοματεπώνυμο: ' + name + '\nΑΜ ΤΕΕ: ' + amtee + '\nΕιδικότητα: ' + spec +
          '\nΈδρα: ' + seat + '\nEmail: ' + email);
      } catch (e2) { console.error('Αποτυχία ειδοποίησης ιδιοκτήτη: ' + e2); }
    }
    return out_('ok');
  } catch (err) {
    console.error(String(err));
    return out_('error');
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// Επιστρέφει αντικείμενο {ΑΜ: true} από το members.csv του ιδιωτικού repo
function loadMembers_(repo, branch, headers, path) {
  var h = { Authorization: headers.Authorization, Accept: 'application/vnd.github.raw',
            'X-GitHub-Api-Version': headers['X-GitHub-Api-Version'] };
  var r = UrlFetchApp.fetch('https://api.github.com/repos/' + repo + '/contents/' +
                            encodeURIComponent(path) + '?ref=' + branch, { headers: h, muteHttpExceptions: true });
  var m = {};
  if (r.getResponseCode() !== 200) { console.error('members.csv: GitHub ' + r.getResponseCode()); return m; }
  r.getContentText('UTF-8').split(/\r?\n/).forEach(function (l) {
    l = l.trim().replace(/^"|"$/g, '');
    if (/^[0-9]{1,8}$/.test(l)) m[l] = true;
  });
  return m;
}

function clean_(s) { return String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim(); }
// Escape CSV + προστασία από CSV/formula injection (= + - @ στην αρχή κελιού)
function csv_(v) {
  v = String(v);
  if (/^[=+\-@]/.test(v)) v = "'" + v;
  return '"' + v.replace(/"/g, '""') + '"';
}
function out_(s) { return ContentService.createTextOutput(s); }
