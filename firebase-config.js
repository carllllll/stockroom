import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Paste the values from Firebase console > Project settings > Your apps > Web app.
const firebaseConfig = {
  apiKey: "AIzaSyBojhuGw4ZVVgijmed2qabqg-VgAYLempk",
  authDomain: "stockmanager-93cce.firebaseapp.com",
  projectId: "stockmanager-93cce",
  storageBucket: "stockmanager-93cce.firebasestorage.app",
  messagingSenderId: "1073725847701",
  appId: "1:1073725847701:web:682782eac96e853c62839c"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);