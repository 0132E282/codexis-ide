import { configureStore } from '@reduxjs/toolkit';
import createSagaMiddleware from 'redux-saga';
import { appReducer } from '@/store/app-slice';
import { chatSessionsReducer } from '@/store/chat-sessions-slice';
import { editorTypographyReducer } from '@/store/editor-typography-slice';
import { languageReducer } from '@/store/language-slice';
import { splitDragReducer } from '@/store/split-drag-slice';
import { uiReducer } from '@/store/ui-slice';
import { workbenchTabsReducer } from '@/store/workbench-tabs-slice';
import { themeReducer } from '@/store/theme-slice';
import { rootSaga } from '@/store/root-saga';

const sagaMiddleware = createSagaMiddleware();

export const store = configureStore({
    reducer: {
        app: appReducer,
        theme: themeReducer,
        language: languageReducer,
        editorTypography: editorTypographyReducer,
        workbenchTabs: workbenchTabsReducer,
        splitDrag: splitDragReducer,
        chatSessions: chatSessionsReducer,
        ui: uiReducer,
    },
    middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({
            thunk: false,
            serializableCheck: false,
            immutableCheck: false,
        }).concat(sagaMiddleware),
});

sagaMiddleware.run(rootSaga);

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
