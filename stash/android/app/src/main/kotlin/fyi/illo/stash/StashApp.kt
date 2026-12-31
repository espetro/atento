package fyi.illo.stash

import android.app.Application

class StashApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Hub.schedule(this)
    }
}
