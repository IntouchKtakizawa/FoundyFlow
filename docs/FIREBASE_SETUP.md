# Firebase setup (Google sign-in and sync)

FoundyFlow is hosted on GitHub Pages. Firebase provides only Authentication and Firestore. Everything below fits the free **Spark** plan. **Do not upgrade to Blaze or add billing for this app.**

## 1. Create the project

1. Open <https://console.firebase.google.com> and choose **Add project**.
2. Pick a name, for example `foundyledger`. Google Analytics is not needed: turn it **off**.
3. Leave the plan on **Spark**.

## 2. Enable Google sign-in

1. Go to **Build → Authentication → Get started → Sign-in method → Google**, enable it and choose a support email.
2. Go to **Authentication → Settings → Authorized domains** and add `intouchktakizawa.github.io`. `localhost` is already listed.

## 3. Create the database

1. Go to **Build → Firestore Database → Create database**.
2. Choose **production mode**.
3. Choose the location `asia-southeast1` (Singapore), the closest to Bangkok. The location cannot be changed later.

## 4. Publish the security rules

> **Upgrading to 0.3.0:** publish the updated `firestore.rules` before or together with the new app, or savings goals and templates cannot be saved.

Choose one:

- **Console:** open Firestore → **Rules**, paste the contents of `firestore.rules`, then **Publish**.
- **CLI** (signs in through your browser; no keys are stored in the repo):

```bash
npx firebase-tools@15 login
```

```bash
npx firebase-tools@15 deploy --only firestore:rules --project <your-project-id>
```

## 5. Register the web app

1. Go to **Project settings → General → Your apps → Web (`</>`)**.
2. Register it as "FoundyFlow". Firebase Hosting is not needed.
3. Copy these six values:

| Variable | Config key |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_STORAGE_BUCKET` | `storageBucket` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `VITE_FIREBASE_APP_ID` | `appId` |

These are public client identifiers, not secrets. The security rules protect the data.

- **Local development:** copy `.env.example` to `.env.local` and fill in the values. The file is git-ignored.
- **GitHub Pages:** go to **Repository → Settings → Secrets and variables → Actions → Variables** and add the same six names.

## 6. Deploy

Deployment is gated on purpose:

1. In **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Run the **Deploy to GitHub Pages** workflow by hand. To deploy on every push to `main`, set the repository variable `PAGES_PUBLISH` to `true`.

## Optional: App Check

App Check reduces abuse of your Firebase project from other sites.

- **How:** the app supports reCAPTCHA Enterprise when `VITE_FIREBASE_APPCHECK_SITE_KEY` is set.
- **Cost:** reCAPTCHA Enterprise lives in Google Cloud and may ask for a billing account. Skip it unless you have decided that is acceptable. The app works without it, and the security rules are the real access control.
- **If you enable it:** register the site key under **App Check**, add the variable, and only then turn on enforcement for Firestore.

## Free-tier budget (Spark)

| Resource | Free per day | What FoundyFlow uses |
| --- | --- | --- |
| Firestore document reads | 50,000 | A cold start reads every document once, for example about 1,500 for a year of daily use. Afterwards the offline cache and listener resume tokens read only changes. |
| Firestore writes / deletes | 20,000 / 20,000 | One per change, plus one history entry |
| Stored data | 1 GiB | A year of personal records is a few MB |
| Google sign-in | Free | |

If the daily limit is reached, Firestore stops serving until the quota resets. Nothing is charged on Spark.

## Verify

1. Sign in on a phone and record a transaction.
2. Sign in on a computer with the same Google account. The transaction appears within seconds.
3. Put one device in airplane mode and record a change. Its sync status shows **Offline**, and the change uploads after reconnecting.
