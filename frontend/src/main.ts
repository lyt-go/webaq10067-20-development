import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import { installHandoffGlobal } from './handoff/global-api'
import './styles/global.css'

installHandoffGlobal()

const app = createApp(App)
app.use(router)
app.mount('#app')
