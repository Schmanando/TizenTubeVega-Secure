const dial = require("@patrickkfkan/peer-dial");
const express = require('express');
const cors = require('cors');
const uuid = require('uuid');
const app = express();

const corsOptions = {
    origin: ['https://www.youtube.com', 'https://youtube.com'],
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: false,
    optionsSuccessStatus: 204
};

app.use(cors(corsOptions));

const PORT = global.isTizenTube ? 8095 : 8085;
const apps = {
    "YouTube": {
        name: "YouTube",
        state: "stopped",
        allowStop: true,
        pid: null,
        additionalData: {},
        launch(launchData) {
            const tbPackageId = tizen.application.getAppInfo().packageId;
            tizen.application.launchAppControl(
                new tizen.ApplicationControl(
                    "http://tizen.org/appcontrol/operation/view",
                    null,
                    null,
                    null,
                    [
                        new tizen.ApplicationControlData("module", [JSON.stringify(
                            {
                                moduleName: '@foxreis/tizentube',
                                moduleType: 'npm',
                                args: launchData
                            }
                        )])
                    ]
                ), `${tbPackageId}.${global.isTizenTube ? 'TizenTubeStandalone' : 'TizenBrewStandalone'}`);
        }
    }
};

const dialServer = new dial.Server({
    expressApp: app,
    port: PORT,
    prefix: "/dial",
    manufacturer: 'Reis Can',
    modelName: 'TizenBrew',
    friendlyName: `TizenTube (${tizen.systeminfo.getCapability('http://tizen.org/system/model_name')})`,
    uuid: uuid.v5(tizen.systeminfo.getCapability('http://tizen.org/system/tizenid'), '4bcbc514-bdd6-4163-8215-316526fd1d9b'),
    delegate: {
        getApp(appName) {
            return apps[appName];
        },
        launchApp(appName, launchData, callback) {
            const safeLaunchData = typeof launchData === 'string' ? launchData.slice(0, 4096) : '';
            console.log(`Got request to launch ${appName}`);
            const app = Object.prototype.hasOwnProperty.call(apps, appName) ? apps[appName] : null;
            if (!app) {
                callback(null);
                return;
            }
            const parsedData = safeLaunchData.split('&').reduce((acc, cur) => {
                const parts = cur.split('=');
                const key = parts[0];
                const value = parts[1];

                if (key && key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
                    acc[key] = typeof value !== 'undefined' ? value : '';
                }

                return acc;
            }, Object.create(null));

            if (parsedData.yumi) {
                app.additionalData = parsedData;
                app.state = "running";
                callback("");
                return;
            }
            app.pid = "run";
            app.state = "starting";
            app.launch(safeLaunchData);
            app.state = "running";
            callback(app.pid);
        },
        stopApp(appName, pid, callback) {
            console.log(`Got request to stop ${appName} with pid: ${pid}`);
            const app = Object.prototype.hasOwnProperty.call(apps, appName) ? apps[appName] : null;
            if (app && app.pid === pid) {
                app.pid = null;
                app.state = "stopped";
                callback(true);
            } else {
                callback(false);
            }
        }
    }
});


setInterval(() => {
    tizen.application.getAppsContext((appsContext) => {
        const tbPackageId = tizen.application.getAppInfo().packageId;
        const app = appsContext.find(app => app.appId === `${tbPackageId}.${global.isTizenTube ? 'TizenTubeStandalone' : 'TizenBrewStandalone'}`);
        if (!app) {
            apps["YouTube"].state = "stopped";
            apps["YouTube"].pid = null;
            apps["YouTube"].additionalData = {};
        }
    });
}, 5000);

app.listen(PORT, () => {
    dialServer.start();
});