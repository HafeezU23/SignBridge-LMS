import { combineReducers, configureStore } from "@reduxjs/toolkit";
import userReducer from "./features/userSlice";

const reducer = combineReducers({
  user: userReducer,
});

// Reuse the store across hot reloads in development (womens pattern); browser only.
const saved = globalThis as { __reduxStore?: ReturnType<typeof makeStore> };
const makeStore = () => configureStore({ reducer });

export const store = typeof window === "undefined" ? makeStore() : (saved.__reduxStore ??= makeStore());
store.replaceReducer(reducer);

export type RootState = ReturnType<typeof reducer>;
export type AppDispatch = typeof store.dispatch;
