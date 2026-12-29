#!/usr/bin/env node
/* What a data window shows of a record: its time, its source and its energies (js/hso-live.js), held against Helios's rules.
 *  - The archives stamp some records at their start. A window has them at their middle, once, and has every record whose middle it holds.
 *  - Geotail's ions: CPI's definitive file first, then the key parameters' solar-wind analyzer, then the hot-plasma one, and the rows' names say so. A
 *    glitch and a flow that the hot-plasma analyzer denies are left out. Where the values drawn are doubtful, or CDAWeb did not send what they are
 *    compared with, the window says so.
 *    A record gives the same values, source and time in every window that holds it.
 *  - THEMIS's ESA energies are each probe's own.
 * The page's own reader runs on rows that CDAWeb and NOAA/NCEI sent on 2026-12-25, and THEMIS-C's energies are those of its L2 files. What is expected is
 * what Helios's readers (fetchWind, fetchDscovr, fetchAce, fetchStereo, fetchGeotail) gave for the same rows that day. The rule for Geotail's records
 * that are left out came after that, from 58 windows of 1994 to 2022, and was widened the same day after an independent check, from 105. The rule for the
 * temperature came last: it was found on 123 windows and measured once on 152 others. They are those of Helios's HSODataClient.geotailIons: change both.
 * No requests. Run: node tools/records_check.js [folder of another copy of the site]
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.resolve(process.argv[2] || path.join(__dirname, "..")), src = ["omni", "igrf14", "hso-live"].map(n => new vm.Script(fs.readFileSync(path.join(root, `js/${n}.js`), "utf8").replace("STARTS = 3,", "STARTS = 1e9,"), { filename: `${n}.js` }));
const ROWS = {
  "WI_H1_SWE": `
2024-05-10T14:33:01.950Z,10,455,-455,9.09,-6.44,30.8,14
2024-05-10T14:34:42.472Z,10,454,-454,8.26,-7.79,31,14.3
2024-05-10T14:36:22.994Z,10,456,-456,7.63,-7.54,30.3,12.8
2024-05-10T16:33:20.670Z,10,449,-448,20.4,-6.99,31.7,15.3
2024-05-10T16:35:01.192Z,10,442,-441,27.2,6.88,26.8,10.2
2024-05-10T16:36:41.714Z,7,653,-651,45,32.5,103,43.2
2024-05-10T16:38:19.094Z,10,671,-664,-5.17,96.7,123,45.7
2024-05-10T16:39:59.616Z,6,677,-673,9.74,75.6,101,50.4
2024-05-10T18:33:48.796Z,10,618,-614,34.1,68,124,40.8
2024-05-10T18:35:29.317Z,7,626,-625,27.9,32.9,144,37
2024-05-10T18:37:09.838Z,2,666,-666,6.52,22.8,99999.9,18`,
  "WI_K0_SWE": `
2024-05-10T16:35:37.339Z,-439.8,31.7,3.9,24.4,10.7
2024-05-10T16:37:57.167Z,-663.3,22.0,31.3,55.3,56.0`,
  "WI_H0_MFI@0": `
2024-05-10T16:35:30.000Z,-3.962274,2.664535,0.7634916
2024-05-10T16:36:30.000Z,-0.938097,2.794441,1.627392
2024-05-10T16:37:30.000Z,0.2068873,6.93735,7.862234
2024-05-10T16:38:30.000Z,-3.710118,13.00098,-0.7139372
2024-05-10T16:39:30.000Z,0.65174,17.20165,-2.446555`,
  "DSCOVR_H1_FC": `
2017-09-07T20:28:00.000000000Z,-476.9,-40.4,-11.7,23.6,3.4,33765.06
2017-09-07T20:29:00.000000000Z,-477.1,-39.8,-8.3,23.5,3.5,33334.45
2017-09-07T20:30:00.000000000Z,-477.2,-37.1,-8,23.3,3.3,32896.93
2017-09-07T22:28:00.000000000Z,-477.8,-41.3,-8.7,33.9,2.7,69537.23
2017-09-07T22:28:59.000000000Z,-658.2,46.1,-35.6,67.3,2.8,274044.88
2017-09-07T22:30:00.000000000Z,-664.3,50.5,-23.9,65.5,4.6,259634.3
2017-09-07T22:31:01.000000000Z,-672.5,68.9,-16.8,67.7,4.5,277850.44
2017-09-08T00:30:00.000000000Z,-619.7,120,-12.5,85.2,3.2,439819.16
2017-09-08T00:31:00.000000000Z,-607.8,48.9,-50,117.2,3.6,831452.94`,
  "m1m_dscovr": `
2017-09-07T22:28:00.000Z,-1.81,6.53,-8.29,0
2017-09-07T22:29:00.000Z,5.26,11.93,-15.46,0
2017-09-07T22:30:00.000Z,6.61,14.02,-19.31,0
2017-09-07T22:31:00.000Z,7.61,12.42,-22.49,0`,
  "f1m_dscovr": `
2017-09-07T22:28:00.000Z,0,5.26,495.6,212135,-495.4,-12.6,-4.1
2017-09-07T22:29:00.000Z,0,6.52,623.3,211897,-622.6,27.4,-15.4
2017-09-07T22:30:00.000Z,0,8.05,667.1,335403,-665.2,43.3,-27.3
2017-09-07T22:31:00.000Z,0,8.17,677.3,355044,-673.4,69.7,-20.2`,
  "AC_K0_MFI": `
2024-10-10T12:45:00.000Z,-7.216,2.09,0.535
2024-10-10T12:50:00.000Z,-7.539,0.231,-1.115
2024-10-10T14:45:00.000Z,-5.418,2.31,13.467
2024-10-10T14:50:00.000Z,0.896,8.471,24.47
2024-10-10T14:55:00.000Z,7.246,19.391,20.287
2024-10-10T16:45:00.000Z,-6.466,-24.359,-0.817
2024-10-10T16:50:00.000Z,3.746,-28.448,-17.436`,
  "AC_K0_SWE": `
2024-10-10T12:45:00.000Z,0.79,378.6,110681
2024-10-10T12:50:00.000Z,1.98,372.1,50821
2024-10-10T14:45:00.000Z,1.39,528.7,110245
2024-10-10T14:50:00.000Z,-999.9,-999.9,-1000
2024-10-10T14:55:00.000Z,-999.9,-999.9,-1000
2024-10-10T16:45:00.000Z,18.92,735.8,508609
2024-10-10T16:50:00.000Z,25.38,755.4,453383`,
  "STA_L1_HET": `
2024-05-20T03:58:08.000Z,0.0785,0,0,0,0,0,0,0,0,0,0,0,0,0
2024-05-20T03:59:08.000Z,0.0392,0.0196,0,0.0181,0.0129,0,0.00903,0,0,0.00707,0,0,0,0
2024-05-20T04:00:08.000Z,0,0.059,0,0,0.013,0,0.00906,0,0,0,0,0,0,0`,
  "STA_L2_MAGPLASMA_1M": `
2024-05-20T03:59:08.000Z,-3.190889,-0.3608603,0.03186641,3.222878,0.9557222,5.96,476,77400,NaN,NaN,NaN,4.5831,23.075,4.1328,1.31
2024-05-20T04:00:08.000Z,-3.163464,-0.3645664,0.1880434,3.209981,0.9557222,5.89,475,75700,NaN,NaN,NaN,4.5267,22.659,4.0998,1.2892`,
  "GE_K0_MGF": `
2008-02-14T03:59:13.703Z,-43,7,33
2008-02-14T04:00:17.703Z,-28,16,18`,
  "GE_K0_CPI": `
2003-10-29T01:00:20.208Z,368.382,5687,-637,-564,-41,91.256,1697,-89,2
2003-10-29T01:01:24.208Z,-1.0E31,1216,-310,-167,31,90.682,1603,-99,-6
2003-10-29T01:02:28.208Z,38.324,1258,-310,-24,-0,82.677,1741,-59,-3
2003-10-29T01:03:32.208Z,38.146,1230,-304,-23,-1,80.733,1752,-45,5
2003-10-29T01:04:36.208Z,38.745,1246,-309,-29,-3,89.091,1590,-48,6
2005-01-21T16:33:24.247Z,0.255,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.931,1325,-10,32
2005-01-21T16:34:28.247Z,0.249,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.656,2246,72,35
2005-01-21T16:35:32.247Z,0.266,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.594,1760,-27,51
2005-01-21T16:36:36.247Z,0.247,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.668,1820,-19,80
2005-01-21T18:10:28.247Z,20.332,2944,-671,-166,26,29.731,423,-657,-181
2005-01-21T18:11:32.247Z,19.653,3410,-723,-181,61,29.143,524,-715,-211
2005-01-21T18:12:36.247Z,17.971,3537,-734,-174,88,24.317,547,-737,-196
2005-01-21T18:13:40.247Z,19.503,3214,-696,-199,-14,24.742,532,-696,-221
2008-02-14T03:58:24.203Z,0.114,-1.0E31,-1.0E31,-1.0E31,-1.0E31,4.503,59,-599,-70
2008-02-14T03:59:28.203Z,1.842,2130,-586,-9,1,6.075,153,-593,-64
2008-02-14T04:00:32.203Z,1.994,2128,-594,-26,10,8.37,48,-580,-72
2008-02-14T04:01:36.203Z,0.152,-1.0E31,-1.0E31,-1.0E31,-1.0E31,15.91,45,-607,-90
2008-02-14T04:02:40.203Z,2.85,2079,-597,-15,32,10.744,51,-630,-102
2008-02-14T04:03:44.203Z,2.503,2359,-636,-24,43,10.177,42,-653,-115
2008-02-14T07:16:48.335Z,0.039,-1.0E31,-1.0E31,-1.0E31,-1.0E31,7.442,118,-594,-81
2008-02-14T07:17:52.335Z,2.622,1954,-574,58,-21,2.69,159,-584,-60
2008-02-14T07:18:56.335Z,3.052,2087,-603,-22,2,10.506,80,-603,-83
2008-02-14T07:20:00.335Z,0.027,-1.0E31,-1.0E31,-1.0E31,-1.0E31,11.732,63,-623,-96
2008-02-14T07:21:04.335Z,2.492,2142,-605,-5,-34,2.717,299,-583,-31
2008-02-14T07:22:08.335Z,5.675,1944,-585,94,13,14.641,49,-576,-74
2008-02-14T07:23:12.335Z,0.772,893,-142,106,-35,5.188,662,-367,104
2008-02-14T07:24:16.335Z,10.467,1865,-527,120,-39,13.683,566,-421,40
2008-02-14T07:25:20.335Z,3.131,1004,-290,209,-20,10.923,421,-179,184
2008-02-14T07:26:24.335Z,1.257,1367,-224,258,-11,10.154,419,-274,195
2008-02-14T07:27:28.335Z,1.992,1721,-356,303,-39,11.405,403,-98,182
2008-02-14T07:28:32.335Z,0.777,1266,-139,258,6,10.165,389,1,189
2011-08-05T18:51:12.636Z,0.024,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.140,3827,-136,45
2011-08-05T18:52:16.636Z,0.038,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.183,3822,60,232
2011-08-05T18:53:20.636Z,0.017,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.102,7666,9,69
2011-08-05T18:54:24.636Z,0.032,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.198,2645,199,141
2011-08-05T18:55:28.636Z,0.023,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.145,5865,201,-46
2011-08-05T18:56:32.636Z,0.026,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.120,2894,-284,-180
2011-08-05T18:57:36.636Z,0.050,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.126,4373,-113,-17
2011-08-05T18:58:40.636Z,429.533,852,-162,355,-5,0.284,3240,-131,162
2011-08-05T18:59:44.636Z,0.030,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.169,4037,101,114
2011-08-05T19:00:48.636Z,0.026,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.171,4007,-191,-66
2011-08-05T19:01:52.636Z,0.015,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.172,5743,-131,-180
2011-08-05T19:02:56.636Z,0.054,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.082,9011,-20,-19
2011-08-05T19:04:00.636Z,0.025,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.212,2992,51,90
2011-08-05T19:05:04.636Z,0.025,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.205,3138,-186,-3
2011-08-05T19:06:08.636Z,0.092,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.267,3888,-3,67
2020-08-29T23:53:35.724Z,0.460,2240,-419,-176,-83,22.141,112,-381,-114
2020-08-29T23:54:39.724Z,9.124,1114,-422,-94,-29,24.037,100,-387,-121
2020-08-29T23:55:43.724Z,3.396,661,-325,-83,-25,22.090,117,-377,-121
2020-08-29T23:56:47.724Z,5.033,1417,-480,-111,-48,22.782,103,-373,-112
2020-08-29T23:57:51.724Z,8.132,937,-388,-81,-31,22.128,113,-364,-107
2020-08-29T23:58:55.724Z,0.471,2330,-454,-183,-91,27.338,106,-365,-112
2020-08-30T00:00:33.224Z,0.613,2051,-485,-175,-56,29.902,95,-367,-114
2020-08-30T00:01:37.224Z,9.562,1038,-404,-103,-20,30.717,90,-372,-123
2020-08-30T00:02:41.224Z,6.079,795,-358,-94,-12,32.916,83,-365,-116
2020-08-30T00:03:45.224Z,2.042,1708,-514,-144,-38,30.392,85,-361,-123
2020-08-30T00:04:49.224Z,7.839,975,-390,-91,-9,30.327,88,-357,-118
2021-03-10T05:53:12.927Z,1.255,779,-283,44,14,6.571,14,-408,31
2021-03-10T05:54:16.927Z,0.460,608,-35,59,10,7.749,20,-404,25
2021-03-10T05:55:20.927Z,0.982,829,-272,29,13,8.954,10,-409,32
2021-03-10T05:56:24.927Z,1.515,748,-299,27,10,7.932,21,-397,20`,
  "GE_H0_CPI": `
2003-10-29T01:00:43.697Z,-617,-55,23,787000,3.2
2003-10-29T01:01:47.626Z,-583,-28,5,1490000,3.5
2003-10-29T01:02:48.511Z,-607,-36,-1,1200000,3.53
2003-10-29T01:03:49.395Z,-616,-28,-10,981000,3.54
2003-10-29T01:04:50.280Z,-609,-51,-25,1300000,3.79
2005-01-21T16:33:32.320Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.411
2005-01-21T16:34:20.216Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.418
2005-01-21T16:35:08.108Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.451
2005-01-21T16:35:56.004Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.445
2005-01-21T16:36:43.892Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.448
2005-01-21T18:10:07.352Z,-689,-155,47,1770000,21.8
2005-01-21T18:10:55.248Z,-720,-179,56,2220000,20.4
2005-01-21T18:11:43.140Z,-728,-165,79,2220000,18.2
2005-01-21T18:12:31.032Z,-691,-209,-30,1930000,19.2
2005-01-21T18:13:18.924Z,-678,-180,-10,1940000,20.3
2008-02-14T03:57:55.089Z,-596,-20,3,159000,2.58
2008-02-14T03:59:30.899Z,-599,-41,12,192000,2.47
2008-02-14T04:01:06.651Z,-604,-25,31,210000,3.53
2008-02-14T04:02:45.395Z,-640,-35,41,174000,3.07
2008-02-14T07:16:32.906Z,-585,17,-14,276000,3.78
2008-02-14T07:18:08.658Z,-617,-37,8,169000,3.7
2008-02-14T07:19:44.410Z,-603,-22,-28,208000,3.46
2008-02-14T07:21:23.154Z,-586,69,15,363000,6.3
2008-02-14T07:22:58.906Z,-497,107,-36,1790000,11.8
2008-02-14T07:24:37.650Z,-343,195,-28,499000,4.01
2008-02-14T07:26:13.402Z,-338,218,-32,670000,3.66
2008-02-14T07:27:49.152Z,-319,190,6,157000,1.38
2020-08-29T23:53:32.640Z,-409,-101,-36,491000,10.200
2020-08-29T23:55:26.088Z,-409,-98,-45,495000,9.340
2020-08-29T23:57:13.560Z,-396,-92,-41,439000,9.440`,
  "THC_L2_ESA@2": `
2008-02-26T04:50:01.114Z,0.300165,274.6587,NaN,2120.748,23476.22,1443.437,21388.46,9527.363,22334.32,17218.39,45728.28,43774.5,72499.86,73884.9,133496.9,143784.2,140637.2,121544.5,154972.9,142588.9,56130.36,27937.59,15563.3,6615.513,6999.578,2539.915,NaN,NaN,NaN,NaN,NaN,NaN,NaN,NaN,278.0348,272.5609,273.3805,-31.48636,-4.533531,12.47107`,
  "THC_L2_ESA@3": `
2008-02-26T04:50:01.114Z,0.2836742,66.49354,NaN,4650.889,19959.84,9763.516,7916.963,6892.404,8591.589,17603.06,30915.32,22027.79,44182.86,76459.97,111101.9,223486.9,421726.7,1043447,1993328,3236659,4715359,6529968,7555059,8525896,8338212,7143676,5866747,5190215,6.955231e+07,2.794069e+08,7.077473e+07,1.011294e+08,1.008128e+08,1.29254e+08,65.87606,66.79305,66.81152,16.78884,-9.089999,57.27549`,
  "THC_L2_ESA@6": `
2008-02-26T04:50:01.114Z,0
2008-02-26T04:50:04.119Z,0`,                                       // thc_eesa_solarwind_flag (the second is of the spin of GMOM's record)
  "THC_L2_GMOM@2": `
2008-02-26T04:50:02.617Z,0,4385.367,4891.086,13864.85,28598.2,61741.33,90102.41,126074,97949.6,96450.32,120169.4,106565.9,87218.72,68872.81,27420.09,21205,19255.24,16201.75,3789.25,9415.058,0,0,0,3.805545,6.842744,20.27862,56.04744,145.3741,168.7518,129.2355,153.3581,40.38461,1.180693,0.0004264199,0,0,0,0,0,0,NaN,NaN,NaN,NaN,NaN,NaN,NaN,NaN`,
  "THC_L2_GMOM@3": `
2008-02-26T04:50:02.617Z,1.319209e+08,1.043978e+08,1.086111e+08,7.747348e+07,2.633911e+08,7.902608e+07,5042802,5790018,6846030,7798773,7887425,7381430,6002496,4700299,3341575,1988802,1026781,511308.4,198719.4,88293.59,63222.12,63646.41,46034.55,17052.39,14809.65,18530.87,0,18545.45,0,0,0,0.1893111,1.319149,4.455422,13.35102,38.59792,11.46714,0,0,0,13.87993,0,0,0,0,0`,
  "THC_L2_ESA@0": `
2008-02-26T04:51:04.213Z,NaN,9022.753,4807.351,7062.386,7288.906,19025.47,28206.54,26697.56,36322.27,95798.41,103652.4,110016.3,139706.5,128961.2,131521.9,139794.1,139080.5,121473.3,70784.8,62417.38,50125.77,41022.66,23595.82,17643.18,24563.99,16864.04,4202.351,14818.95,1203.164,1972.184,5902.888,4989.273`,};
/** What HAPI's info says of HET's channels, MeV. */
const HET = { parameters: [{ name: "Time", type: "isotime" }, { name: "Electron_Flux", size: [3], bins: [{ centers: [1.05, 2.1, 3.4] }] }, { name: "Proton_Flux", size: [11], bins: [{ centers: [14.35, 16.05, 18.15, 22.3, 25.1, 28, 31.5, 34.6, 38.05, 50, 80] }] }] };
/** The energies in THEMIS-C's L2 files of that hour, eV, ascending (…_en_eflux_yaxis). */
const FILE = {
  thc_peir: [6.456, 11.203, 19.177, 33.418, 57.722, 100.064, 172.976, 299.623, 447.725, 589.752, 776.969, 1021.907, 1345.454, 1771.154, 2332.045, 3069.14, 4040.16, 5318.399, 7000.691, 9215.394, 12130.734, 15968.108, 21019.543, 24885.777],
  thc_peer: [7.226, 9.153, 12.526, 15.898, 20.715, 27.942, 36.613, 48.175, 63.109, 83.343, 109.839, 144.043, 189.328, 249.547, 328.072, 432.13, 567.983, 748.158, 985.661, 1296.389, 1706.84, 2246.882, 2958.427, 3893.504, 5125.338, 6746.909, 8881.062, 11690.628, 15389.022, 20257.105, 26665.346, 31570.041],
  thc_ptirf: [6.456, 11.203, 19.177, 33.418, 57.722, 100.064, 172.976, 299.623, 447.725, 589.752, 776.969, 1021.907, 1345.454, 1771.154, 2332.045, 3069.14, 4040.16, 5318.399, 7000.691, 9215.394, 12130.734, 15968.108, 21019.543, 25000, 26000, 28000, 30000, 34000, 41000, 53000, 67400, 95400, 142600, 207400, 297000, 421800, 654600, 1134600, 2329800, 4005000],
  thc_pterf: [7.226, 9.153, 12.526, 15.898, 20.715, 27.942, 36.613, 48.175, 63.109, 83.343, 109.839, 144.043, 189.328, 249.547, 328.072, 432.13, 567.983, 748.158, 985.661, 1296.389, 1706.84, 2246.882, 2958.427, 3893.504, 5125.338, 6746.909, 8881.062, 11690.628, 15389.022, 20257.105, 26665.346, 27000, 28000, 29000, 30000, 31000, 41000, 52000, 65500, 93000, 139000, 203500, 293000, 408000, 561500, 719500],
  thc_peif: [5.696, 7.215, 9.874, 12.532, 16.329, 22.026, 28.861, 37.975, 49.747, 65.697, 86.583, 113.545, 149.242, 196.711, 258.61, 340.636, 447.725, 589.752, 776.969, 1021.907, 1345.454, 1771.154, 2332.045, 3069.14, 4040.16, 5318.399, 7000.691, 9215.394, 12130.734, 15968.108, 21019.543, 24885.777],};

let fails = 0, passes = 0;
const ok = (c, what) => { if (c) passes++; else { fails++; console.log(`  FAIL ${what}`); } };
const same = (x, y, what) => ok(JSON.stringify(x) === JSON.stringify(y), `${what}: ${JSON.stringify(x)}, not ${JSON.stringify(y)}`);
const near = (x, y, tol, what) => ok(x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) <= tol * Math.abs(y[i])), `${what}: ${x.map(v => +v.toPrecision(5))}, not ${y.map(v => +v.toPrecision(5))}`);

/** A craft's window at `at`, from the kept rows. A set in `without` has nothing, one in `lost` answers 500. The archives give the rows with from ≤ tag < to. */
async function open(key, at, { without = [], lost = [] } = {}) {
  const T0 = Date.parse(at) - 7200e3, asked = [];
  const answer = async (url) => {
    if (/\/hapi\/info\?id=STA_L1_HET/.test(url)) return Response.json(HET);
    const u = /\/hapi\/data\?/.test(url) && new URL(url), id = u && u.searchParams.get("id");
    if (!u) return new Response("", { status: 404 });
    asked.push(id);
    if (lost.includes(id)) return new Response("", { status: 500 });
    if (!ROWS[id] || without.includes(id)) return new Response("", { status: 404 });
    const [a, b] = ["time.min", "time.max"].map(k => Date.parse(u.searchParams.get(k)));
    return new Response(ROWS[id].trim().split("\n").filter(r => { const t = Date.parse(r.slice(0, r.indexOf(",")).replace(/(\.\d{3})\d*Z/, "$1Z")); return t >= a && t < b; }).join("\n") + "\n");
  };
  const env = { document: { body: null }, location: { search: `?t=${at}`, hash: "" }, console: { warn() {}, log() {}, info() {} }, setTimeout: (f, ms, ...x) => setTimeout(f, ms >= 2e4 ? ms : 0, ...x), clearTimeout, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, performance, fetch: (u) => answer(String(u)), addEventListener() {}, dispatchEvent: () => true, DecompressionStream,
    ...Object.fromEntries(["Event", "CustomEvent", "URL", "URLSearchParams", "Response", "Blob", "AbortController", "AbortSignal", "DOMException", "TextDecoder", "TextEncoder"].map(k => [k, globalThis[k]])) };
  env.window = env; vm.createContext(env); for (const s of src) s.runInContext(env);
  const r = await env.HSO_SOURCE.mission(key), when = (s) => new Date(Math.round(T0 + s * 1000)).toISOString().slice(11, 23);
  const col = (ds, c, k = 0) => { const s = r.sv[ds]; if (!s) return []; const n = s.cols[c] || 1; return Array.from(s.t, (_, i) => s[c][i * n + k]); };
  /** The times of a set's records that have a value of c. */
  const times = (ds, c) => { const v = c ? col(ds, c) : null; return r.sv[ds] ? Array.from(r.sv[ds].t).filter((_, i) => !v || Number.isFinite(v[i])).map(when) : []; };
  const title = (k) => (r.relabel && r.relabel[k] && r.relabel[k].title) || "";
  /** What a set says of its records: the archive's set that was moved, and by how much; where they are from, one after the other or once for all. */
  const moved = (ds) => { const m = r.sv[ds] && r.sv[ds].moved; return m ? m.join(" ") : ""; }, from = (ds) => { const s = r.sv[ds] && r.sv[ds].source; return Array.isArray(s) ? Array.from(s) : s; };
  return { ...r, col, times, title, asked, moved, from, said: env.HSO_SOURCE.short(key) };
}
const num = (v) => v.filter(Number.isFinite);

(async () => {
  // ── the time of a record ──
  // Wind, the shock of 2024-05-10: the field jumps between its minutes of 16:36:30 and 16:37:30. The first record of the wind behind the shock has its middle at
  // 16:37:27; its tag, 16:36:41, is before the field moves. Of the window's edges: the first record's tag is before the window, the last one's middle after it.
  let w = await open("wind", "2024-05-10T16:36:00Z");
  same(w.times("dis"), ["14:35:28.472", "14:37:08.994", "16:34:06.670", "16:35:47.192", "16:37:27.714", "16:39:05.094", "16:40:45.616", "18:34:34.796", "18:36:15.317"], "Wind's plasma records");
  same(w.times("dis", "speed"), w.times("dis"), "…each with its speed"); near(w.col("dis", "speed").slice(3, 5), [442, 653], 1e-6, "…the shock between them");
  same(w.times("fgm"), ["16:35:30.000", "16:36:30.000", "16:37:30.000", "16:38:30.000", "16:39:30.000"], "Wind's field stays");
  same(["dis", "fgm"].map(w.moved), ["WI_H1_SWE 46", ""], "what is said to be moved: Wind's plasma alone");
  // Where every fit is rejected the browse data are drawn, at their tags, and nothing is said to be moved
  const fits = ROWS.WI_H1_SWE; ROWS.WI_H1_SWE = fits.replace(/Z,\d+,/g, "Z,0,");
  w = await open("wind", "2024-05-10T16:36:00Z"); same([w.times("dis"), w.moved("dis")], [["16:35:37.339", "16:37:57.167"], ""], "Wind's browse data in place of rejected fits"); ROWS.WI_H1_SWE = fits;
  // DSCOVR, the shock of 2017-09-07, from CDAWeb and from NOAA's copies
  w = await open("dscovr", "2017-09-07T22:30:20Z");
  same(w.times("dis"), ["20:29:30.000", "20:30:30.000", "22:28:30.000", "22:29:29.000", "22:30:30.000", "22:31:31.000", "00:30:30.000"], "DSCOVR's plasma records");
  same(w.times("fgm"), ["22:28:30.000", "22:29:30.000", "22:30:30.000", "22:31:30.000"], "NOAA's copy of DSCOVR's field");
  same(w.moved("dis"), "DSCOVR_H1_FC 30", "what is said to be moved: DSCOVR's plasma");
  w = await open("dscovr", "2017-09-07T22:30:00Z", { without: ["DSCOVR_H1_FC"] });
  same(w.times("dis"), ["22:28:30.000", "22:29:30.000", "22:30:30.000", "22:31:30.000"], "NOAA's copy of DSCOVR's plasma");
  same(["fgm", "dis"].map(w.moved), ["m1m_dscovr 30", "f1m_dscovr 30"], "what is said to be moved: NOAA's copies");
  // ACE after its science plasma ended (2024-07-09): five-minute records, and no fill
  w = await open("ace", "2024-10-10T14:48:00Z");
  same(["fgm", "dis"].map(w.moved), ["AC_K0_MFI 135", "AC_K0_SWE 135"], "what is said to be moved: ACE's browse data");
  same(w.times("dis", "n"), ["12:47:15.000", "12:52:15.000", "14:47:15.000", "16:47:15.000"], "ACE's browse plasma records");
  near(num(w.col("dis", "speed")), [378.6, 372.1, 528.7, 735.8], 1e-6, "…their speeds"); near(num(w.col("dis", "tp")), [9.5377, 4.3794, 9.5002, 43.829], 1e-4, "…and temperatures, eV");
  same(w.times("fgm"), ["12:47:15.000", "12:52:15.000", "14:47:15.000", "14:52:15.000", "14:57:15.000", "16:47:15.000"], "ACE's browse field");
  // STEREO-A: HET alone
  w = await open("sta", "2024-05-20T06:00:00Z");
  same(w.times("het"), ["03:59:38.000", "04:00:38.000"], "STEREO-A's HET records"); same(w.times("dis"), ["03:59:08.000", "04:00:08.000"], "STEREO-A's plasma stays"); same(["het", "dis", "fgm"].map(w.moved), ["STA_L1_HET 30", "", ""], "what is said to be moved: STEREO-A's HET alone");

  // ── Geotail's ions ──
  // The wind and the bow shock of 2008-02-14. The definitive records are 95.75 or 98.75 s apart: the middle of each is half of its own step on, and that of
  // one before a gap 49.5 s. OMNI has 2.5 to 3.1 cm⁻³ from 04 to 07:15.
  w = await open("geotail", "2008-02-14T05:59:30Z");
  const DEF = ["03:58:42.994", "04:00:18.775", "04:01:56.023", "04:03:34.895", "07:17:20.782", "07:18:56.534", "07:20:33.782", "07:22:11.030", "07:23:48.278", "07:25:25.526", "07:27:01.277", "07:28:38.652"];
  same(w.times("dis"), DEF, "Geotail's density records"); same(w.times("cpiV"), DEF, "Geotail's velocity records");
  near(w.col("dis", "n"), [2.58, 2.47, 3.53, 3.07, 3.78, 3.7, 3.46, 6.3, 11.8, 4.01, 3.66, 1.38], 1e-6, "…the densities are the definitive file's");
  near(w.col("cpiV", "v"), [-596, -599, -604, -640, -585, -617, -603, -586, -497, -343, -338, -319], 1e-6, "…and so is Vx");
  same([w.sv.dis.says["CPI solar wind, GE_H0_CPI"], w.sv.cpiV.says["CPI solar wind, GE_H0_CPI"], w.sv.cpiT.says, w.notes.includes("below about 325")], [undefined, undefined, {}, false], "…in a wind of 600 km/s neither a saved file nor the note says anything of slow wind");
  same(w.times("fgm"), ["03:59:36.703", "04:00:40.703"], "Geotail's field"); same(["fgm", "dis", "cpiV", "cpiT"].map(w.moved), ["GE_K0_MGF 23", "GE_H0_CPI 48 to 50", "GE_H0_CPI 48 to 50", "GE_H0_CPI 48 to 50"], "what is said to be moved: Geotail's field and its definitive plasma"); same(w.banner, null, "…and no notice");
  same(["n", "vi", "geSpeed"].map(w.title), ["Ion density  (CPI solar wind, GE_H0_CPI)", "Ion velocity  V  (≈GSE, CPI solar wind, GE_H0_CPI)", "Flow speed  |V|  (CPI solar wind, GE_H0_CPI)"], "the rows' names");
  // The sheath of 2005-01-21, and the magnetosphere before it: there the definitive file has no velocity, and the density is the hot-plasma analyzer's.
  w = await open("geotail", "2005-01-21T18:00:00Z");
  same(w.times("dis"), ["16:33:24.247", "16:34:28.247", "16:35:32.247", "16:36:36.247", "18:10:31.300", "18:11:19.194", "18:12:07.086", "18:12:54.978", "18:13:42.924"], "2005-01-21: the density records");
  near(w.col("dis", "n"), [0.931, 0.656, 0.594, 0.668, 21.8, 20.4, 18.2, 19.2, 20.3], 1e-6, "…the hot-plasma analyzer's, then the definitive file's"); same(w.times("cpiV").length, 5, "…a velocity in the sheath alone");
  near(w.col("cpiT", "v").map(x => x * 1.5), [1325, 2246, 1760, 1820, 423, 524, 547, 532], 1e-6, "…the temperature is the hot-plasma analyzer's throughout");
  same([w.title("n"), w.title("vi"), w.title("geT")], ["Ion density  (CPI solar wind, GE_H0_CPI; hot plasma, GE_K0_CPI)", "Ion velocity  V  (≈GSE, CPI solar wind, GE_H0_CPI)", "Tᵢ, scalar  (CPI hot plasma, GE_K0_CPI)"], "…the rows' names");
  const [DEFINITIVE, KEY, HOT] = ["CPI solar wind, GE_H0_CPI", "CPI solar wind, GE_K0_CPI", "CPI hot plasma, GE_K0_CPI"];
  same(["dis", "cpiV", "cpiT"].map(w.from), [[...Array(4).fill(HOT), ...Array(5).fill(DEFINITIVE)], Array(5).fill(DEFINITIVE), Array(8).fill(HOT)], "each record says where it is from");
  same(Object.values(w.sv).filter(s => s.from !== undefined), [], "…as `source`: `from` is OMNI's, which the figure calls for each value (hso.js)");
  // LEP's speed beside CPI's: the row and the set name it (a made-up record in the file's units: 3.1 cm⁻³, 612 km/s, 178° and 2°)
  ROWS.GE_K0_LEP = `2008-02-14T04:00:10.000Z,310,612,178,2,${Array(256).fill(1).join(",")},0,${Array(64).fill(65535).join(",")}`;
  w = await open("geotail", "2008-02-14T05:59:30Z"); same([w.title("geSpeed"), w.from("lep"), w.col("lep", "speed")], ["Flow speed  |V|  (CPI solar wind, GE_H0_CPI; LEP, GE_K0_LEP)", "LEP, GE_K0_LEP", [612]], "the flow speed's two sources"); delete ROWS.GE_K0_LEP;
  // 2003-10-29, penetrating radiation: the hot-plasma analyzer reads 81 to 91 cm⁻³ and 1.6 keV in a wind of 3.5 cm⁻³. The density does not reach the figure.
  // The mean energy does. The solar-wind analyzer has 68 to 128 eV, and the flow's energy is 9 to 20 times its mean energy: this hot wind behind a shock is
  // not told from the sheath.
  w = await open("geotail", "2003-10-29T03:00:00Z");
  near(w.col("dis", "n"), [3.2, 3.5, 3.53, 3.54, 3.79], 1e-6, "2003-10-29: the densities"); near(w.col("cpiT", "v").map(x => x * 1.5), [1697, 1603, 1741, 1752, 1590], 1e-6, "…and the temperature is the hot-plasma analyzer's");
  const HEATED = "The temperature from CPI's hot-plasma analyzer can read far too high here. Solar energetic particles can cause that.", HOTWIND = "In the solar wind, the temperature from CPI's hot-plasma analyzer can read far too high.";
  same([w.banner.endsWith(HEATED), w.notes.includes(HEATED), w.sv.cpiT.says], [true, true, { [HOT]: HEATED }], "…and the window, its note and a saved file say that it can be far too high");
  // Where the definitive file has nothing (it ends on 2020-08-29) or does not come, the key parameters stand in: the solar-wind analyzer's density where it has a velocity.
  for (const how of ["without", "lost"]) {
    w = await open("geotail", "2008-02-14T06:00:00Z", { [how]: ["GE_H0_CPI"] });
    const at = ["03:59:28.203", "04:00:32.203", "04:02:40.203", "04:03:44.203", "07:17:52.335", "07:18:56.335", "07:21:04.335", "07:22:08.335", "07:23:12.335", "07:24:16.335", "07:25:20.335", "07:26:24.335", "07:27:28.335", "07:28:32.335"];
    same(w.times("dis"), at, `${how} the definitive file: the density records`); near(w.col("dis", "n"), [1.842, 1.994, 2.85, 2.503, 2.622, 3.052, 2.492, 5.675, 0.772, 10.467, 3.131, 1.257, 1.992, 0.777], 1e-6, "…the solar-wind analyzer's");
    same(["n", "vi", "geSpeed"].map(w.title), ["Ion density  (CPI solar wind, GE_K0_CPI)", "Ion velocity  V  (≈GSE, CPI solar wind, GE_K0_CPI)", "Flow speed  |V|  (CPI solar wind, GE_K0_CPI)"], "…the rows' names");
    same(w.banner, `${how === "lost" ? "CDAWeb did not send CPI's definitive file (GE_H0_CPI)." : "CPI's definitive file (GE_H0_CPI) has nothing in this window."} Density and velocity are from the key parameters. In the solar wind they can read low. The temperature can read far too high there.`, "…and the window says that they can read low, and the temperature far too high");
    same([...["dis", "cpiV"].map(k => !!(w.sv[k].says || {})[KEY]), w.sv.cpiT.says, w.notes.includes(HOTWIND)], [true, true, { [HOT]: HOTWIND }, true], "…and so do a saved file and the note");
  }
  // After the definitive file's end, 2021-03-10 in the wind: OMNI has 3.9 cm⁻³ and 382 km/s. The key parameters are half of that, and the window says so.
  w = await open("geotail", "2021-03-10T06:00:00Z"); near(w.col("dis", "n"), [1.255, 0.46, 0.982, 1.515], 1e-6, "2021-03-10: the key parameters' density");
  same(w.banner, "CPI's definitive file (GE_H0_CPI) ends on 2020-08-29. Density and velocity are from the key parameters. In the solar wind they can read low. The temperature can read far too high there.", "…and that it can read low");
  ok(!w.asked.includes("GE_H0_CPI"), "the definitive file is not asked for after its end");
  // Its last hours, with the key parameters after them, from three minutes on. (The one before that has 0.6 cm⁻³ among 6 to 10.)
  w = await open("geotail", "2020-08-30T01:58:00Z"); same(w.times("dis")[0], "23:58:03.060", "…its last record alone in a window");
  w = await open("geotail", "2020-08-29T23:30:00Z"); same([w.asked.includes("GE_H0_CPI"), w.from("dis")], [true, [...Array(3).fill(DEFINITIVE), ...Array(4).fill(KEY)]], "2020-08-29: the definitive file's last records, then the key parameters");
  same(w.banner, "CPI's definitive file (GE_H0_CPI) ends on 2020-08-29. Where it has no record, density and velocity are from the key parameters. In the solar wind they can read low. The temperature can read far too high there.", "…and the window says so");
  // A glitch of the key parameters' solar-wind analyzer in the tail: 430 cm⁻³ beside 0.28.
  w = await open("geotail", "2011-08-05T19:00:00Z"); same([w.times("dis").length, w.times("cpiV").length, w.times("hpv").length, w.banner], [15, 0, 15, null], "2011-08-05: a glitch is no velocity, and the hot-plasma analyzer's is drawn");
  ok(Math.max(...w.col("dis", "n")) < 0.3 && /1 key-parameter record of the solar-wind analyzer is left out: the density is more than 100 times/.test(w.notes), "…nor a density, and the note says so");
  // Flows that the hot-plasma analyzer denies, as in solar proton events: far inside the magnetosphere the solar-wind analyzer reads a steady wind of about
  // 280 km/s. `add` puts more rows among those above.
  const add = (...rows) => ["GE_H0_CPI", "GE_K0_CPI"].forEach((id, i) => { ROWS[id] = `${ROWS[id]}\n${rows[i]}`.split("\n").filter(Boolean).sort().join("\n"); }), DENIAL = "Records of CPI's solar-wind analyzer are left out where they show a flow that its hot-plasma analyzer does not. Background counts can cause such records, above all in solar proton events. The hot-plasma density can then be too high.";
  add(`
2001-11-05T17:00:00.668Z,-278,-30,-4,512000,11.400
2001-11-05T17:00:49.400Z,-277,-42,3,535000,11.500
2001-11-05T17:01:38.128Z,-272,-35,-0,528000,12.000
2012-03-09T03:49:26.056Z,-276,-17,7,39800,1.280
2012-03-09T03:51:01.740Z,-262,-23,5,66800,1.350
2012-03-09T03:52:37.425Z,-275,-28,7,56000,1.390
2005-01-20T14:46:48.104Z,-273,-21,-4,218000,4.190
2005-01-20T14:47:35.996Z,-276,-41,-11,271000,4.050`, `
2001-11-05T16:32:41.974Z,5.054,1170,-265,-29,4,17.488,1566,29,-5
2001-11-05T16:33:45.974Z,5.208,1172,-264,-32,4,17.239,1898,35,-13
2001-11-05T16:34:49.974Z,5.468,1117,-261,-29,6,17.946,1793,40,-6
2012-03-09T03:50:03.557Z,0.698,661,-44,-5,-2,3.027,1916,-19,28
2012-03-09T03:51:07.557Z,0.777,948,-60,-6,-11,2.384,2482,47,-7
2012-03-09T03:52:11.557Z,0.377,2117,-2,-18,-9,2.721,2187,-67,50
2012-03-09T03:53:15.557Z,0.788,644,-54,-33,-5,3.087,1778,15,33
2005-01-20T14:44:31.247Z,7.785,1463,-348,56,-26,13.102,1373,-168,64
2005-01-20T14:45:35.247Z,6.691,1343,-317,57,-30,14.062,1216,-160,88
2005-01-20T14:47:43.247Z,3.678,1175,-260,-36,-1,6.779,1761,-18,-5
2005-01-20T14:48:47.247Z,4.419,1092,-267,-29,-9,7.013,1526,-27,4
2005-01-20T14:49:51.247Z,5.425,1194,-294,10,-20,10.322,1470,-82,62
2001-11-05T16:59:21.974Z,10.498,1169,-272,-32,1,32.221,1690,-2,-7
2001-11-05T17:00:25.974Z,10.910,1190,-275,-35,-1,31.215,1702,-3,-5
2001-11-05T17:01:29.974Z,11.046,1190,-274,-40,5,32.772,1683,-4,-0
2001-11-05T17:02:33.974Z,11.733,1153,-267,-38,2,32.953,1719,3,-11
2001-11-05T17:03:37.974Z,12.093,1178,-272,-38,-0,33.618,1776,-1,-12`);
  w = await open("geotail", "2001-11-05T17:00:00Z"); same([w.times("cpiV").length, w.times("hpv").length, w.from("dis")], [0, 8, Array(8).fill(HOT)], "2001-11-05, a proton event at 9 R_E on the night side: neither file's false wind is drawn");
  same([w.banner, (w.sv.dis.says || {})[HOT], w.notes.includes(DENIAL)], [DENIAL, DENIAL, true], "…and the window, its note and a saved file say so");
  w = await open("geotail", "2012-03-09T03:00:00Z"); same([w.times("cpiV").length, w.times("hpv").length], [0, 4], "2012-03-09, another at 10 R_E");
  w = await open("geotail", "2005-01-20T15:00:00Z"); same(w.times("cpiV").length, 0, "2005-01-20: two false records go, though the hot-plasma analyzer has a flow of its own 97 s from one and 111 s from the other");
  // One such record of 2005-01-21 (341 km/s, 0.505 cm⁻³) beside the window's others: it goes, the sheath stays, and only the note tells.
  add(`
2005-01-21T16:22:21.820Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.390
2005-01-21T16:23:09.716Z,-341,-29,-5,-1.0E31,0.505
2005-01-21T16:23:57.608Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.421`, `
2005-01-21T16:22:44.247Z,0.210,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.555,2630,-69,31
2005-01-21T16:23:48.247Z,0.274,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.367,2313,23,-78
2005-01-21T16:24:52.247Z,0.240,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.780,1273,-21,-2`);
  w = await open("geotail", "2005-01-21T18:00:00Z"); same([w.times("cpiV").length, w.times("cpiV")[0], w.times("dis").length, w.times("hpv").length], [5, "18:10:31.300", 12, 0], "2005-01-21: the false record goes, and the sheath's velocities stay");
  near(w.col("dis", "n").slice(0, 3), [0.555, 0.367, 0.78], 1e-6, "…the density there is the hot-plasma analyzer's"); same([w.banner, w.notes.includes(DENIAL)], [null, true], "…and only the note says so");
  // Good records beside hot ions, each at an edge of the rule: the magnetopause of 2004-01-22 and the boundary layer of 2001-03-31, and two sheaths that the
  // hot-plasma analyzer reads as nearly still: 1997-01-10, where LEP has 302 to 327 km/s, and the slow one below the subsolar bow shock on 2005-02-15.
  add(`
2004-01-22T04:55:45.036Z,-282,-92,29,266000,1.940
2004-01-22T04:56:33.738Z,-413,-38,36,718000,5.620
2004-01-22T04:57:22.442Z,-312,-114,20,138000,1.420
2001-03-31T02:32:07.162Z,-359,-99,43,35600,0.652
2001-03-31T02:32:55.898Z,-320,-64,26,129000,1.260
2001-03-31T02:33:44.634Z,-322,1,5,108000,1.310
1997-01-10T04:05:45.916Z,-247,2,36,194000,2.730
1997-01-10T04:06:34.353Z,-266,11,33,109000,2.360
2005-02-15T14:58:03.184Z,-239,34,-14,210000,3.870
2005-02-15T14:58:51.080Z,-254,40,-11,202000,3.220
2005-02-15T14:59:38.972Z,-245,21,-33,193000,3.360`, `
2004-01-22T04:54:56.436Z,0.263,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.705,949,-1,19
2004-01-22T04:56:00.436Z,1.736,1042,-245,-147,15,6.733,1118,-21,26
2004-01-22T04:57:04.436Z,5.262,1707,-413,-42,21,11.754,911,-64,78
2004-01-22T04:58:08.436Z,0.561,2215,-254,-136,8,3.780,1163,-70,36
2004-01-22T04:59:12.436Z,0.447,1604,-133,-28,-10,2.204,2215,-38,38
2001-03-31T02:30:57.559Z,2.676,1149,-311,-91,17,5.328,771,-140,-60
2001-03-31T02:32:01.559Z,0.461,1145,-83,-141,39,2.075,1206,68,-121
2001-03-31T02:33:05.559Z,0.821,1158,-216,-98,19,4.068,1133,51,-50
2001-03-31T02:34:09.559Z,0.914,1247,-262,6,-8,3.164,1291,-85,-10
1997-01-10T04:04:59.371Z,3.185,643,-212,-19,42,32.137,219,10,6
1997-01-10T04:06:03.371Z,2.398,587,-230,-5,32,22.446,225,-5,-47
1997-01-10T04:07:07.371Z,2.057,665,-239,15,32,16.930,212,-17,4
2005-02-15T14:57:36.980Z,3.207,494,-210,46,-22,38.344,156,-87,54
2005-02-15T14:58:40.980Z,3.219,590,-221,43,-13,40.239,163,-72,55
2005-02-15T14:59:44.980Z,3.037,561,-227,35,-36,31.565,156,-84,60
2005-02-15T15:00:48.980Z,2.477,560,-206,29,-33,32.754,159,-77,63`);
  for (const [at, n] of [["2004-01-22T05:00:00Z", 3], ["2001-03-31T03:00:00Z", 3], ["1997-01-10T05:00:00Z", 2], ["2005-02-15T15:00:00Z", 3]]) { w = await open("geotail", at); same(w.from("cpiV").filter(f => f === DEFINITIVE).length, n, `${at.slice(0, 10)}: every good record of the definitive file stays`); }
  // The tail in the proton event of 2017-09-11, where the definitive file's records are minutes apart: the key parameters do not fill a gap of a record or two.
  // One of their false velocities, in a longer gap here, is as slow as the hot ions' own scatter (56 km/s) and stays. It does not take the hot-plasma
  // analyzer's velocity away.
  add(`
2017-09-11T06:21:00.014Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.085
2017-09-11T06:23:17.026Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.161
2017-09-11T06:25:31.060Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.092`, `
2017-09-11T06:19:28.814Z,1.316,514,-91,-35,-3,8.538,821,2,2
2017-09-11T06:20:32.814Z,0.617,2995,-266,-97,-30,9.185,733,-2,12
2017-09-11T06:21:36.814Z,2.014,530,-122,-21,-10,8.128,926,-1,8
2017-09-11T06:22:40.814Z,0.889,1711,-234,-56,-12,9.056,734,-8,4
2017-09-11T06:23:44.814Z,2.130,831,-152,-26,-13,8.469,858,-18,-6
2017-09-11T06:24:48.814Z,0.949,1764,-226,-86,-13,8.962,937,16,-6
2017-09-11T06:25:52.814Z,1.740,737,-116,-40,-18,8.489,828,19,15
2017-09-11T06:26:56.814Z,1.355,1608,-265,-65,-14,9.108,857,-7,-3
2017-09-11T06:28:00.814Z,0.563,1382,-1.0E31,-18,-26,8.972,440,12,3
2017-09-11T06:29:04.814Z,0.000,-1.0E31,-1.0E31,-1.0E31,-1.0E31,8.972,440,12,3
2017-09-11T06:39:44.814Z,0.675,1018,-56,-64,-13,8.333,746,-17,-41`);
  w = await open("geotail", "2017-09-11T08:00:00Z"); same([w.times("cpiV"), w.times("dis").length, w.times("hpv").length, w.banner], [["06:39:44.814"], 11, 11, DENIAL], "2017-09-11: one velocity in eleven leaves the hot-plasma analyzer's its row");

  // A false flow away from proton events: just above the 0.5 cm⁻³ from which the definitive file has a velocity, it can be the background's. In the plasma
  // inside the magnetopause of 2006-04-03 it has 0.7 cm⁻³ and 267 km/s, LEP 2.5 and 16. The key parameters' solar-wind analyzer has no velocity there.
  // Beside it two places where that one has none either, and the hot-plasma analyzer more than half of the speed: the thin wind of 1999-05-11 and the
  // boundary layer of 2012-04-05. Their records stay.
  add(`
2006-04-03T13:57:14.760Z,-267,-29,24,46300,0.719
2006-04-03T13:58:59.500Z,-263,-23,22,64800,0.719
2006-04-03T14:00:38.252Z,-248,-43,31,28900,0.698
2006-04-03T14:02:17.004Z,-264,-34,32,29800,0.803
2006-04-03T14:03:52.764Z,-248,-31,29,76600,0.739
2005-01-21T17:07:51.716Z,-327,-48,8,-1.0E31,0.506
2005-01-21T17:08:39.608Z,-306,-39,-8,33000,0.506
2005-01-21T17:09:27.504Z,-325,-4,9,12000,0.551
2005-01-21T17:10:15.392Z,-340,-42,2,7190,0.511
1999-05-11T17:19:21.760Z,-324,-8,-0,83400,0.528
1999-05-11T17:20:10.512Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.472
1999-05-11T17:21:02.308Z,-310,-4,3,83700,0.522
1999-05-11T17:21:54.108Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.433
1999-05-11T17:22:42.860Z,-311,-7,20,68700,0.523
1999-05-11T17:23:31.612Z,-303,4,27,92500,0.614
1999-05-11T17:24:20.364Z,-285,21,26,94700,0.726
1999-05-11T17:25:12.164Z,-304,11,28,80600,0.598
2012-04-05T00:35:04.529Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.215
2012-04-05T02:04:07.512Z,-227,-29,-6,79900,0.839
2012-04-05T02:05:43.192Z,-238,-17,3,44800,0.715
2012-04-05T02:07:24.852Z,-232,-24,1,63900,0.761
2012-04-05T02:09:06.512Z,-244,-34,-7,52800,0.623
2012-04-05T02:10:42.192Z,-231,-32,4,62000,0.839
2012-04-05T02:12:20.862Z,-238,-29,-8,21300,0.579
2012-04-05T02:13:59.532Z,-212,-36,-2,61900,0.740`, `
2006-04-03T13:58:10.597Z,0.274,-1.0E31,-1.0E31,-1.0E31,-1.0E31,5.700,279,13,-12
2006-04-03T13:59:14.597Z,0.402,502,-1.0E31,-36,13,7.311,237,21,-13
2006-04-03T14:00:18.597Z,0.143,-1.0E31,-1.0E31,-1.0E31,-1.0E31,6.776,340,19,1
2006-04-03T14:01:22.597Z,0.316,801,-1.0E31,-46,37,7.528,289,35,8
2006-04-03T14:02:26.597Z,0.341,581,-1.0E31,-31,14,6.599,300,57,20
2006-04-03T14:03:30.597Z,0.141,-1.0E31,-1.0E31,-1.0E31,-1.0E31,6.491,299,13,4
2005-01-21T17:08:36.247Z,0.297,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.584,1141,-50,-7
2005-01-21T17:09:40.247Z,0.345,1206,-1.0E31,-27,-4,0.947,1315,-97,-45
2005-01-21T17:10:44.247Z,0.307,1426,-1.0E31,-55,8,0.747,1472,-43,26
1999-05-11T17:20:07.174Z,0.183,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.639,173,-239,-15
1999-05-11T17:21:11.174Z,0.218,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.797,71,-204,2
1999-05-11T17:22:15.174Z,0.166,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.290,68,-226,7
1999-05-11T17:24:23.174Z,0.401,456,-68,41,29,1.712,14,-236,-2
1999-05-11T17:25:27.174Z,0.287,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.843,45,-229,15
2012-04-05T00:33:36.099Z,0.013,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.515,325,-100,-17
2012-04-05T00:34:40.099Z,0.008,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.301,79,-86,64
2012-04-05T00:35:44.099Z,0.051,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.270,434,-135,-0
2012-04-05T00:36:48.099Z,0.025,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.409,514,-108,-40
2012-04-05T01:44:00.099Z,0.158,-1.0E31,-1.0E31,-1.0E31,-1.0E31,4.983,97,-104,-28
2012-04-05T01:45:04.099Z,0.107,-1.0E31,-1.0E31,-1.0E31,-1.0E31,3.023,130,-120,-32
2012-04-05T02:04:16.099Z,0.491,352,-1.0E31,-39,-22,6.858,81,-136,-26
2012-04-05T02:05:20.099Z,0.098,-1.0E31,-1.0E31,-1.0E31,-1.0E31,7.723,83,-125,-15
2012-04-05T02:06:24.099Z,0.410,391,-1.0E31,-26,-18,7.608,80,-131,-22
2012-04-05T02:07:28.099Z,0.409,372,-1.0E31,11,-4,9.498,81,-138,-23
2012-04-05T02:08:32.099Z,0.079,-1.0E31,-1.0E31,-1.0E31,-1.0E31,6.223,79,-119,-23
2012-04-05T02:09:36.099Z,0.392,367,-1.0E31,-21,-30,6.507,77,-125,-39
2012-04-05T02:10:40.099Z,0.395,296,-1.0E31,-11,-28,7.492,89,-136,-36
2012-04-05T02:11:44.099Z,0.144,-1.0E31,-1.0E31,-1.0E31,-1.0E31,7.388,74,-136,-29
2012-04-05T02:12:48.099Z,0.329,453,-1.0E31,-60,-54,7.105,57,-123,-25
2012-04-05T02:13:52.099Z,0.345,311,-1.0E31,-4,-36,7.000,77,-119,-39`);
  w = await open("geotail", "2006-04-03T14:00:00Z"); same([w.times("cpiV").length, w.times("hpv").length, w.from("dis"), w.banner], [0, 6, Array(6).fill(HOT), DENIAL], "2006-04-03: a wind of 267 km/s where LEP has 16");
  w = await open("geotail", "2005-01-21T18:59:00Z"); same([w.times("cpiV")[0], w.col("cpiV", "v").length], ["18:10:31.300", 5], "2005-01-21, 17:08 to 17:11: 306 to 340 km/s beside hot plasma that moves with at most a third of it");
  w = await open("geotail", "1999-05-11T17:00:00Z"); same(w.col("cpiV", "v"), [-324, -310, -311, -303, -285, -304], "1999-05-11: the thin wind stays");
  // Slow magnetosheath: the solar-wind analyzer misses most of it. Its speed is too high there and its temperature far too low, and its density can be too.
  const LOW = "In solar wind below about 325 km/s, the density of CPI's definitive file often reads low.", SLOW = "In slow magnetosheath, the density of CPI's definitive file can read several times too low and its speed too high.";
  w = await open("geotail", "2012-04-05T02:00:00Z"); same([w.col("cpiV", "v"), w.banner, w.from("cpiT")], [[-227, -238, -232, -244, -231, -238, -212], SLOW, Array(16).fill(HOT)], "2012-04-05: the boundary layer's velocities stay, the temperature is the hot-plasma analyzer's, and the window says what is doubtful");
  // …and in the magnetosphere an hour and a half before it, cold plasma is no drop-out of the wind's.
  near(w.col("dis", "n").slice(0, 4), [0.515, 0.301, 0.27, 0.409], 1e-6, "…the density of a record of 79 eV, far from any velocity"); same(w.from("dis"), [...Array(6).fill(HOT), ...Array(7).fill(DEFINITIVE)], "…and of two of 80 eV, 19 minutes from the first one here");
  add(`
2004-04-09T07:47:20.646Z,-274,-179,43,498000,3.910
2004-04-09T07:48:08.540Z,-256,-47,-2,462000,7.780
2004-04-09T07:48:59.428Z,-265,30,9,474000,8.970
2004-04-09T07:49:47.320Z,-255,31,5,360000,7.220
2004-04-09T07:50:35.214Z,-250,-27,4,295000,5.390
2004-04-09T07:51:23.108Z,-229,-10,29,418000,6.910
2004-04-09T07:52:11.002Z,-216,-25,38,240000,3.710
2004-04-09T07:52:58.896Z,-244,38,56,144000,2.690
2014-01-08T04:29:08.243Z,-346,-18,17,58000,13.000
2014-01-08T04:30:43.909Z,-346,-21,27,61900,14.100
2014-01-08T04:32:19.575Z,-346,-19,27,62400,14.400
2014-01-08T04:33:55.241Z,-347,-21,27,64000,14.700
2014-01-08T04:35:30.908Z,-347,-21,27,66700,15.100
2014-01-08T04:37:06.574Z,-346,-19,27,61900,14.700
2000-11-09T05:59:14.964Z,-573,-31,46,3210000,0.474
2000-11-09T06:00:15.892Z,-550,12,-54,3050000,0.484
2000-11-09T06:01:19.866Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.308
2000-11-09T06:02:20.794Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.252
2000-11-09T06:03:21.722Z,-559,-8,27,2240000,0.514`, `
2004-04-09T07:46:40.091Z,0.078,-1.0E31,-1.0E31,-1.0E31,-1.0E31,3.357,791,-7,-89
2004-04-09T07:47:44.091Z,3.696,1047,-248,-189,27,29.888,354,-50,-75
2004-04-09T07:48:48.091Z,7.802,754,-250,-18,-11,54.007,299,-46,54
2004-04-09T07:49:52.091Z,7.226,790,-262,30,-6,69.181,309,-25,52
2004-04-09T07:50:56.091Z,5.049,734,-238,-28,-7,65.424,280,-19,35
2004-04-09T07:52:00.091Z,5.258,678,-223,-22,21,70.322,258,-13,43
2004-04-09T07:53:04.091Z,2.259,742,-206,17,55,46.470,307,2,39
2014-01-08T04:29:52.907Z,12.105,655,-344,-13,25,94.369,71,-330,-66
2014-01-08T04:30:56.907Z,13.009,647,-339,-14,35,109.499,63,-330,-67
2014-01-08T04:32:00.907Z,0.825,1377,-275,-44,33,99.229,72,-330,-67
2014-01-08T04:33:04.907Z,13.830,663,-346,-14,37,98.390,62,-330,-69
2014-01-08T04:34:08.907Z,13.127,651,-340,-14,36,108.039,60,-330,-68
2014-01-08T04:35:12.907Z,0.905,1246,-284,-48,32,109.898,57,-329,-67
2014-01-08T04:36:16.907Z,14.362,666,-346,-15,37,112.143,55,-330,-68
2014-01-08T04:37:20.907Z,13.447,642,-340,-14,36,111.269,70,-329,-68
2000-11-09T06:00:10.166Z,-1.0E31,1117,-324,-9,22,106.330,1402,-87,-11
2000-11-09T06:01:14.166Z,-1.0E31,2204,-418,-109,78,103.493,1459,-83,-11
2000-11-09T06:02:18.166Z,-1.0E31,883,-226,-60,20,99.723,1492,-81,-11
2000-11-09T06:03:22.166Z,896.186,2395,-575,81,79,104.013,1421,-80,-13
2000-11-09T06:04:26.166Z,-1.0E31,1067,-308,-37,25,99.445,1478,-70,-4`);
  // 2004-04-09: LEP has 289 and 158 eV at 07:51:24, the definitive file 36.
  w = await open("geotail", "2004-04-09T08:00:00Z"); near(w.col("cpiT", "v").map(x => x * 1.5), [791, 354, 299, 309, 280, 258, 307], 1e-6, "2004-04-09: the sheath's temperature is 2/3 of the hot-plasma analyzer's mean energy");
  same([w.from("dis"), w.banner, w.notes.includes(SLOW), (w.sv.dis.says || {})[DEFINITIVE], (w.sv.cpiV.says || {})[DEFINITIVE]], [[HOT, ...Array(8).fill(DEFINITIVE)], SLOW, true, SLOW, SLOW], "…the density and the velocity are the definitive file's, and the window, its note and a saved file say what is doubtful");
  // The wind in the proton event of 2014-01-08, as slow as 346 km/s: the hot-plasma analyzer has 7 times the density and 70 eV, but it moves with the wind.
  w = await open("geotail", "2014-01-08T05:00:00Z"); near(w.col("cpiT", "v").map(x => x * 11604.518), [58000, 61900, 62400, 64000, 66700, 61900], 1e-4, "2014-01-08: the wind's temperature is the definitive file's"); same(w.banner, null, "…and nothing is said");
  // The wind in the proton event of 2000-11-09: OMNI has 10 cm⁻³, the definitive file 0.5 and the hot-plasma analyzer 104.
  const WILD = "CPI's two analyzers differ by more than 50 times in density here. Solar energetic particles can cause that. Neither may be right.";
  w = await open("geotail", "2000-11-09T06:00:00Z"); same([w.banner, w.notes.includes(WILD), (w.sv.dis.says || {})[HOT], (w.sv.cpiV.says || {})[DEFINITIVE], w.sv.cpiT.says], [`${WILD} ${HEATED}`, true, WILD, WILD, { [HOT]: HEATED }], "2000-11-09: the window says that neither density may be right, nor the temperature");
  // The temperature keeps to one analyzer where a plasma does. It jumped between 31 and 3 eV in the slow wind of 2014-04-27, where OMNI has 2.1 to 2.6 eV.
  // In the proton event of 2001-11-24 the energetic particles are in the hot-plasma analyzer's moments: it has 5 times the density, 520 to 850 eV and 0.4 to
  // 0.8 of the speed. OMNI has 21 eV. The definitive file has the wind's 21 to 31.
  add(`
2014-04-27T10:23:11.996Z,-345,-3,14,35100,4.320
2014-04-27T10:24:56.600Z,-330,14,12,55800,2.240
2014-04-27T10:26:32.236Z,-335,-9,11,37400,2.040
2014-04-27T10:28:13.848Z,-330,-2,7,37100,3.830
2014-04-27T10:29:58.452Z,-335,-6,19,38900,2.790
2014-04-27T10:31:40.068Z,-335,5,13,53100,2.620
2001-11-24T02:45:49.622Z,-381,23,7,318000,7.400
2001-11-24T02:46:38.351Z,-387,19,12,277000,7.020
2001-11-24T02:47:27.081Z,-404,30,16,357000,7.540
2001-11-24T02:48:15.810Z,-389,7,24,258000,6.300
2001-11-24T02:49:04.539Z,-372,-12,18,249000,5.480
2001-11-24T02:49:53.268Z,-390,7,17,318000,6.970
2001-11-24T02:50:41.998Z,-387,3,15,297000,7.200
2001-11-24T02:51:30.727Z,-373,6,16,324000,7.010
2001-11-24T02:52:19.456Z,-382,15,14,334000,7.150
2001-11-24T02:53:08.185Z,-382,24,11,296000,6.840
2001-11-24T02:53:56.915Z,-373,10,11,249000,7.130
2001-11-24T02:54:45.644Z,-381,-0,13,285000,6.690
2001-11-24T02:55:34.373Z,-387,2,12,281000,7.810
2001-11-24T02:56:23.103Z,-382,-9,15,294000,7.580`, `
2014-04-27T10:23:53.752Z,3.803,623,-311,8,-4,7.073,46,-370,-48
2014-04-27T10:24:57.752Z,1.608,505,-202,46,-4,1.200,112,-376,-11
2014-04-27T10:26:01.752Z,0.448,735,-53,37,-21,2.414,40,-356,-16
2014-04-27T10:27:05.752Z,0.486,530,-45,33,-20,1.633,62,-346,-14
2014-04-27T10:28:09.752Z,0.036,-1.0E31,-1.0E31,-1.0E31,-1.0E31,3.490,71,-341,-39
2014-04-27T10:29:13.752Z,2.401,569,-275,14,-11,3.059,62,-324,-37
2014-04-27T10:30:17.752Z,1.371,566,-231,15,-3,3.555,43,-332,-36
2014-04-27T10:31:21.752Z,0.022,-1.0E31,-1.0E31,-1.0E31,-1.0E31,4.262,30,-325,-47
2014-04-27T10:32:25.752Z,1.568,607,-255,39,-4,2.671,102,-344,-27
2001-11-24T02:45:44.434Z,5.717,1153,-368,-4,-3,21.707,1268,-160,12
2001-11-24T02:46:48.434Z,6.613,1173,-392,24,12,31.061,873,-265,23
2001-11-24T02:47:52.434Z,7.015,1219,-407,31,18,30.870,965,-267,22
2001-11-24T02:48:56.434Z,5.885,1188,-388,3,27,32.118,914,-292,2
2001-11-24T02:50:00.434Z,5.728,1212,-385,-4,20,29.488,958,-290,-7
2001-11-24T02:51:04.434Z,6.667,1181,-389,5,16,36.555,799,-302,10
2001-11-24T02:52:08.434Z,6.521,1112,-373,6,19,39.663,784,-295,8
2001-11-24T02:53:12.434Z,6.469,1165,-386,20,13,37.989,810,-290,5
2001-11-24T02:54:16.434Z,6.702,1120,-374,12,13,35.298,811,-281,18
2001-11-24T02:55:20.434Z,6.207,1143,-382,-1,15,33.762,853,-286,19
2001-11-24T02:56:24.434Z,7.041,1122,-383,-1,14,35.798,855,-261,8`);
  w = await open("geotail", "2014-04-27T10:30:00Z"); near(w.col("cpiT", "v").map(x => x * 11604.518), [35100, 55800, 37400, 37100, 38900, 53100], 1e-4, "2014-04-27: the slow wind's temperature is the definitive file's in every record");
  w = await open("geotail", "2001-11-24T02:50:00Z"); near(w.col("cpiT", "v").map(x => x * 11604.518), [318000, 277000, 357000, 258000, 249000, 318000, 297000, 324000, 334000, 296000, 249000, 285000, 281000, 294000], 1e-4, "2001-11-24: the wind's temperature is the definitive file's in a proton event too"); same([w.banner, w.sv.cpiT.says], [null, {}], "…and nothing is said");
  // One source over a stretch, by most of eleven of the definitive file's records. In the proton event of 2012-05-17 that file has the wind in about half of
  // them: in its gaps nothing is drawn, where the hot-plasma analyzer has 215 to 1060 eV. OMNI has 0.9 eV and 5 cm⁻³ there.
  add(`
2012-05-17T11:08:28.684Z,-283,-31,-14,118000,0.568
2012-05-17T11:10:04.352Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.353
2012-05-17T11:11:40.016Z,-342,-54,-45,139000,1.380
2012-05-17T11:13:15.676Z,-300,-61,59,36800,0.558
2012-05-17T11:14:51.340Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.373
2012-05-17T11:16:27.008Z,-317,-49,10,131000,1.200
2012-05-17T11:18:02.672Z,-324,-27,-49,113000,1.270
2012-05-17T11:19:38.336Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.481
2012-05-17T11:21:14.000Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.355
2012-05-17T11:22:49.664Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.442
2012-05-17T11:24:25.328Z,-335,-53,5,201000,1.390
2012-05-17T11:26:00.996Z,-385,-24,-53,196000,1.610
2012-05-17T11:27:36.656Z,-295,-25,28,47200,0.665
2012-05-17T11:29:12.320Z,-336,-46,39,125000,1.150
2012-05-17T11:30:47.988Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.484
2012-05-17T11:32:23.652Z,-327,-40,-15,186000,0.658
2012-05-17T11:33:59.316Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.488
2012-05-17T11:35:34.980Z,-307,-61,37,62500,1.020
2012-05-17T11:37:10.644Z,-333,-45,-42,164000,1.600
2012-05-17T11:38:46.308Z,-353,-33,-32,173000,1.890`, `
2012-05-17T11:08:17.598Z,0.291,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.031,953,-249,-50
2012-05-17T11:09:21.598Z,0.125,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.463,1518,-27,-62
2012-05-17T11:10:25.598Z,0.158,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.774,1132,32,-6
2012-05-17T11:11:29.598Z,0.102,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.098,693,-131,30
2012-05-17T11:12:33.598Z,0.787,914,-274,-69,-97,1.801,679,-239,-74
2012-05-17T11:13:37.598Z,0.296,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.127,393,-153,-47
2012-05-17T11:14:41.598Z,0.079,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.768,443,-199,-90
2012-05-17T11:15:45.598Z,0.139,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.866,1151,-61,-24
2012-05-17T11:16:49.598Z,0.635,494,-196,-53,0,2.267,354,-275,-39
2012-05-17T11:17:53.598Z,0.226,-1.0E31,-1.0E31,-1.0E31,-1.0E31,3.480,205,-250,-58
2012-05-17T11:18:57.598Z,0.598,1019,-213,-41,-110,2.603,335,-189,-51
2012-05-17T11:20:01.598Z,0.235,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.422,465,-163,-43
2012-05-17T11:21:05.598Z,0.113,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.852,641,-110,-49
2012-05-17T11:22:09.598Z,0.061,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.438,1582,-103,6
2012-05-17T11:23:13.598Z,0.187,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.978,1058,-165,37
2012-05-17T11:24:17.598Z,0.176,-1.0E31,-1.0E31,-1.0E31,-1.0E31,3.304,266,-225,-32
2012-05-17T11:25:21.598Z,0.794,945,-309,-95,-30,2.141,389,-274,-58
2012-05-17T11:26:25.598Z,0.743,816,-285,-26,-101,2.414,420,-220,20
2012-05-17T11:27:29.598Z,0.432,1324,-119,-45,-96,1.712,496,-229,-80
2012-05-17T11:28:33.598Z,0.157,-1.0E31,-1.0E31,-1.0E31,-1.0E31,2.451,396,-224,-32
2012-05-17T11:29:37.598Z,0.598,581,-200,-52,30,1.793,477,-258,-41
2012-05-17T11:30:41.598Z,0.168,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.896,465,-238,-56
2012-05-17T11:31:45.598Z,0.191,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.959,747,-116,-38
2012-05-17T11:32:49.598Z,0.385,865,-1.0E31,-66,-83,0.707,1291,-114,-76
2012-05-17T11:33:53.598Z,0.141,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.722,759,-160,-20
2012-05-17T11:34:57.598Z,0.173,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.159,818,-69,25
2012-05-17T11:36:01.598Z,0.544,542,-78,-70,39,3.996,215,-257,-69
2012-05-17T11:37:05.598Z,0.247,-1.0E31,-1.0E31,-1.0E31,-1.0E31,3.727,249,-269,-59
2012-05-17T11:38:09.598Z,0.829,980,-313,-58,-104,2.382,374,-280,-30`);
  w = await open("geotail", "2012-05-17T12:00:00Z");
  same(w.times("cpiT").map((t, i) => `${t.slice(0, 5)} ${w.from("cpiT")[i] === HOT ? "hot" : "beam"}`), ["11:09 beam", "11:11 hot", "11:12 hot", "11:13 hot", "11:14 hot", "11:17 beam", "11:18 beam", "11:25 beam", "11:27 hot", "11:30 beam", "11:36 beam", "11:37 beam", "11:39 beam"], "2012-05-17: which analyzer's temperature is drawn");
  same([(w.sv.dis.says || {})[DEFINITIVE], (w.sv.cpiV.says || {})[DEFINITIVE], w.notes.includes(LOW)], [LOW, LOW, true], "…a saved file and the note say that the density is often low in slow wind");
  // The bow shock of 2008-02-14 with the rows after it: the wind's temperature until 07:22, then the sheath's. A hot-plasma value 13 s after the wind's last
  // record, of 441 eV beside 31, is half of the sheath's: nothing is drawn within 96 s of the wind but the wind's own.
  add(`
2008-02-14T07:08:28.162Z,-642,-7,-6,234000,2.540
2008-02-14T07:10:03.914Z,-605,-12,6,190000,3.150
2008-02-14T07:11:42.658Z,-612,-42,9,167000,3.760
2008-02-14T07:13:18.410Z,-562,74,76,485000,8.890
2008-02-14T07:14:57.154Z,-545,20,39,746000,6.720
2008-02-14T07:29:33.880Z,-384,1,-38,609000,4.670
2008-02-14T07:31:00.656Z,-362,192,18,854000,2.140
2008-02-14T07:32:36.408Z,-346,159,19,425000,3.890
2008-02-14T07:34:12.160Z,-314,146,-14,557000,4.590
2008-02-14T07:35:47.912Z,-439,86,-27,1210000,10.800
2008-02-14T07:37:23.664Z,-590,-40,-49,243000,2.740`, `
2008-02-14T07:09:20.335Z,1.725,2421,-624,30,-4,2.285,156,-710,-95
2008-02-14T07:10:24.335Z,0.056,-1.0E31,-1.0E31,-1.0E31,-1.0E31,4.107,68,-617,-81
2008-02-14T07:11:28.335Z,2.300,2161,-603,11,3,11.725,70,-613,-95
2008-02-14T07:12:32.335Z,3.022,2078,-601,-27,4,9.883,53,-612,-89
2008-02-14T07:13:36.335Z,0.140,-1.0E31,-1.0E31,-1.0E31,-1.0E31,7.003,270,-565,54
2008-02-14T07:14:40.335Z,8.763,1839,-563,91,87,6.836,100,-610,-55
2008-02-14T07:15:44.335Z,6.540,1693,-545,42,45,8.016,116,-573,-55
2008-02-14T07:30:40.335Z,2.259,1800,-492,9,-98,11.180,441,-332,-51
2008-02-14T07:31:44.335Z,1.679,1221,-305,250,28,6.346,442,-288,84
2008-02-14T07:32:48.335Z,1.322,680,-153,157,5,11.809,299,-134,158
2008-02-14T07:33:52.335Z,1.818,1972,-415,234,58,18.498,394,-192,128
2008-02-14T07:34:56.335Z,3.405,765,-234,169,-14,14.968,314,-149,153
2008-02-14T07:36:00.335Z,3.213,1001,-306,146,-21,43.516,200,-339,214
2008-02-14T07:37:04.335Z,6.951,1679,-500,103,-27,10.514,513,-387,104
2008-02-14T07:38:08.335Z,1.501,2031,-569,-23,-77,4.170,186,-587,-68`);
  w = await open("geotail", "2008-02-14T05:59:30Z"); const T = w.times("cpiT").map((t, i) => [t, w.col("cpiT", "v")[i]]);
  near(T.filter(r => r[0] < "07:22:30").map(r => r[1] * 11604.518), [159000, 192000, 210000, 174000, 234000, 190000, 167000, 485000, 746000, 276000, 169000, 208000, 363000], 1e-4, "2008-02-14: the wind's temperature is the definitive file's");
  same(T.filter(r => r[0] > "07:22:30").slice(0, 6).map(r => `${r[0]} ${Math.round(r[1] * 1.5)}`), ["07:24:16.335 566", "07:25:20.335 421", "07:26:24.335 419", "07:27:28.335 403", "07:28:32.335 389", "07:30:40.335 441"], "…the sheath's is 2/3 of the hot-plasma analyzer's mean energy");
  same(w.title("geT"), "Tᵢ, scalar  (CPI solar wind, GE_H0_CPI; hot plasma, GE_K0_CPI)", "…and the row's name has both");
  // The edge of the magnetosheath on 2004-04-08: seven records of 9 to 40 eV with a velocity, and five before and after them without one. A record without a
  // velocity is no wind.
  add(`
2004-04-08T13:24:20.804Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.251
2004-04-08T13:25:08.696Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.276
2004-04-08T13:25:56.592Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.342
2004-04-08T13:26:47.420Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.352
2004-04-08T13:27:35.372Z,-316,-100,1,141000,1.210
2004-04-08T13:28:23.264Z,-321,-115,2,138000,1.340
2004-04-08T13:29:11.156Z,-318,-119,2,140000,1.320
2004-04-08T13:30:02.044Z,-330,-155,-4,178000,1.640
2004-04-08T13:30:52.932Z,-353,-153,-65,472000,2.470
2004-04-08T13:31:40.824Z,-315,-104,-34,390000,1.280
2004-04-08T13:32:28.716Z,-335,-39,-2,109000,0.532
2004-04-08T13:33:16.612Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.403
2004-04-08T13:34:04.504Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.338
2004-04-08T13:34:52.400Z,-314,-49,-13,52400,0.839
2004-04-08T13:35:40.292Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.339
2004-04-08T13:36:28.184Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.312
2004-04-08T13:37:16.080Z,-428,-129,-32,99900,0.812`, `
2004-04-08T13:24:58.591Z,0.100,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.578,1349,6,15
2004-04-08T13:26:02.591Z,0.181,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.476,1068,-187,-70
2004-04-08T13:27:06.591Z,0.163,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.836,893,-135,-59
2004-04-08T13:28:10.591Z,0.915,1014,-224,-144,-26,3.127,337,-176,-60
2004-04-08T13:29:14.591Z,0.972,955,-241,-147,-5,3.607,243,-202,-81
2004-04-08T13:30:18.591Z,1.264,1191,-281,-196,-34,2.614,384,-214,-158
2004-04-08T13:31:22.591Z,2.072,1160,-333,-180,-98,2.173,432,-291,-144
2004-04-08T13:32:26.591Z,0.654,1044,-161,-129,-55,1.010,870,-201,-154
2004-04-08T13:33:30.591Z,0.199,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.627,662,-174,-55
2004-04-08T13:34:34.591Z,0.214,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.010,590,-50,-20
2004-04-08T13:35:38.591Z,0.273,-1.0E31,-1.0E31,-1.0E31,-1.0E31,1.778,403,-93,-37
2004-04-08T13:36:42.591Z,0.148,-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.639,1422,-87,-97`);
  w = await open("geotail", "2004-04-08T14:00:00Z"); same([w.times("cpiV").length, [...new Set(w.from("cpiT"))]], [7, [HOT]], "2004-04-08: a few records with a velocity are no wind");
  // A record gives the same source, value and time in every window that holds it. Windows that begin and that end at every half minute of three stretches
  // of real records, held against one with the whole stretch inside
  const seenIn = (r) => { const out = new Map(); for (const [ds, cs] of [["dis", [["n", 0]]], ["cpiV", [["v", 0], ["v", 1], ["v", 2]]], ["cpiT", [["v", 0]]]]) if (r.sv[ds]) { const t = r.times(ds), f = r.from(ds), v = cs.map(([c, k]) => r.col(ds, c, k)); t.forEach((x, i) => out.set(`${ds} ${x}`, `${v.map(q => q[i])} ${f[i]}`)); } return out; };
  for (const [day, whole, from, to, least] of [["2004-04-08", "13:30", "13:23:00", "13:39:00", 25], ["2008-02-14", "05:50", "03:57:00", "04:06:00", 10], ["2008-02-14", "07:20", "07:07:00", "07:40:00", 60], ["2012-05-17", "11:20", "11:07:00", "11:41:00", 40]]) {
    const all = seenIn(await open("geotail", `${day}T${whole}:00Z`)), other = [], at = (ms) => new Date(ms).toISOString().slice(0, 19) + "Z", clockOf = (k) => Date.parse(`${day}T${k.split(" ")[1]}Z`), there = (k) => clockOf(k) >= Date.parse(`${day}T${from}Z`) && clockOf(k) <= Date.parse(`${day}T${to}Z`); let cuts = 0;
    for (let s = Date.parse(`${day}T${from}Z`); s <= Date.parse(`${day}T${to}Z`); s += 30e3) for (const side of [1, -1]) {
      const got = seenIn(await open("geotail", at(s + side * 7260e3))), inside = (k) => there(k) && side * (clockOf(k) - s) >= 0; cuts++;
      for (const k of new Set([...all.keys(), ...got.keys()])) if (inside(k) && all.get(k) !== got.get(k)) other.push(`${at(s)} ${side > 0 ? "on" : "back"}: ${k} ${got.get(k)}, not ${all.get(k)}`);
    }
    const n = [...all.keys()].filter(there).length;
    ok(n >= least, `${day} ${from}: ${n} values`); ok(!other.length, `${day} ${from}: ${other.length} values are other ones in ${cuts} windows that begin or end there: ${other.slice(0, 3).join("; ")}`);
  }
  // Eleven records of a stretch with gaps: one more than ten minutes away does not count. (Made up: cold wind to 12:00, then a hot plasma 11 minutes on)
  {
    const was = [ROWS.GE_H0_CPI, ROWS.GE_K0_CPI], z = (m) => new Date(Date.UTC(2005, 6, 1, 12) + m * 6e4).toISOString(), wind = [-1.6, -0.8, 0], far = [11, 11.8, 12.6, 13.4, 14.2, 15];
    ROWS.GE_H0_CPI = [...wind.map(m => `${z(m)},-400,0,0,100000,5`), ...far.map(m => `${z(m)},-1.0E31,-1.0E31,-1.0E31,-1.0E31,0.3`)].join("\n"); ROWS.GE_K0_CPI = [...wind, ...far].map(m => `${z(m + 0.4)},5,900,-400,0,0,5,900,-390,0`).join("\n");
    w = await open("geotail", "2005-07-01T12:00:00Z"); same(w.from("cpiT").slice(0, 3), Array(3).fill(DEFINITIVE), "a wind before a gap of eleven minutes stays the wind"); [ROWS.GE_H0_CPI, ROWS.GE_K0_CPI] = was;
  }
  const about = fs.readFileSync(path.join(root, "app.html"), "utf8");
  same(["In solar wind below about 325 km/s the definitive density often reads low too: about 0.6 of OMNI's, and 0.3 on 2009-02-10.", "In solar wind below about 325 km/s the ion temperature often reads about 2 times OMNI's. In solar proton events it can read far too high. Without the definitive file it can read far too high in any solar wind"].map(t => about.includes(t)), [true, true], "\"About the data\" says where the density is often low and the temperature too high");
  // Without the key parameters nothing can be compared, and the false wind of 2001-11-05 stays. The window says that they did not come.
  const BLIND = "CDAWeb did not send CPI's key parameters (GE_K0_CPI).", FALSE = " Without them, false records of its definitive file cannot be left out.";
  w = await open("geotail", "2001-11-05T17:00:00Z", { lost: ["GE_K0_CPI"] }); same([w.times("cpiV").length, w.banner, w.notes.includes(BLIND + FALSE), (w.sv.dis.says || {})[DEFINITIVE]], [3, BLIND + FALSE, true, BLIND + FALSE], "2001-11-05 without the key parameters");
  w = await open("geotail", "2017-09-11T08:00:00Z", { lost: ["GE_K0_CPI"] }); same([w.banner, w.said], ["No Geotail data came for this window.", "GE_K0_CPI data from 05:44 to 10:16 UT did not load: CDAWeb did not deliver them."], "…and with nothing else, a file that did not come is no lack of data");
  const field = ROWS.GE_K0_MGF; ROWS.GE_K0_MGF += "\n2017-09-11T06:21:00.000Z,-43,7,33";
  w = await open("geotail", "2017-09-11T08:00:00Z", { lost: ["GE_K0_CPI"] }); same([w.times("cpiV").length, w.times("dis").length, w.banner], [0, 0, BLIND], "2017-09-11 without them: no plasma, and the window says why"); ROWS.GE_K0_MGF = field;
  // Made-up records, 60 of them 48 s apart: [Vx, Vy, n, T in K] of the solar-wind analyzer and [n, energy, Vx, Vy] of the hot-plasma one
  const wasK = ROWS.GE_K0_CPI, wasH = ROWS.GE_H0_CPI, made = async (sw, hot) => {
    const at = (i, s) => new Date(Date.UTC(2005, 6, 1, 11) + 48e3 * i + s * 1e3).toISOString(), I = Array.from({ length: 60 }, (_, i) => i);
    ROWS.GE_H0_CPI = I.map(i => `${at(i, -24)},${sw[0]},${sw[1]},0,${sw[3]},${sw[2]}`).join("\n"); ROWS.GE_K0_CPI = I.map(i => `${at(i, 0)},${sw[2]},900,${sw[0]},${sw[1]},0,${hot(i).join()}`).join("\n");
    const r = await open("geotail", "2005-07-01T12:00:00Z"); ROWS.GE_K0_CPI = wasK; ROWS.GE_H0_CPI = wasH; return [r.banner, [...new Set(r.from("cpiT"))], (r.sv.dis.says || {})[DEFINITIVE] || null];
  };
  same(await made([-280, 0, 5, 3e5], i => [i >= 20 && i < 25 ? 60 : 10, 300, -100, 0]), [null, [HOT], null], "slow magnetosheath in 5 of 60 records: nothing is said");
  same(await made([-330, 0, 5, 3e4], () => [300, 4, -315, 0]), [null, [DEFINITIVE], null], "a cold wind with 60 times the density in the hot-plasma analyzer: nothing is said");
  same(await made([-200, -200, 5, 3e5], () => [40, 300, -190, -190]), [null, [HOT], null], "a flow along Y as much as along X is no slow sheath");
  // 330 km/s are 568 eV, and 18 times the mean energy of 21.0 eV (244,000 K)
  same([(await made([-330, 0, 5, 2.4e5], () => [10, 300, -315, 0]))[1], (await made([-330, 0, 5, 2.48e5], () => [5, 50, -315, 0]))[1]], [[DEFINITIVE], [HOT]], "it is wind above 18 times the definitive file's own mean energy, whatever the hot-plasma analyzer has");
  // half of the speed, and 0.35 of a background's 2.5 keV
  same([(await made([-330, 0, 5, 3e4], () => [40, 900, -165, 0]))[1], (await made([-330, 0, 5, 3e4], () => [40, 850, -165, 0]))[1]], [[DEFINITIVE], [HOT]], "…where the hot-plasma analyzer's share of the speed and its mean energy over 2.5 keV have a sum above 0.85");
  same([(await made([-328, 0, 5, 3e4], () => [5, 50, -315, 0]))[2], (await made([-322, 0, 5, 3e4], () => [5, 50, -315, 0]))[2], (await made([-322, 0, 5, 3e5], () => [5, 50, -315, 0]))[2]], [null, LOW, null], "the density is said to be low in wind below 325 km/s, and in no other plasma");
  same([(await made([-330, 0, 5, 3e5], () => [5, 690, -315, 0]))[0], (await made([-330, 0, 5, 3e5], () => [5, 710, -315, 0]))[0], (await made([-330, 0, 5, 3e4], () => [5, 710, -315, 0]))[0]], [null, HEATED, null], "the temperature is said to be false above 700 eV, outside the wind");
  // What the two rules cannot tell is said in the note and in a saved file (issues 24 and 25), and is so: the wind, and records of it without a velocity or without a density
  {
    const THIN = "A density of CPI's solar-wind analyzer without a velocity is drawn only where none of the loaded hours has a velocity of that analyzer or a density of the hot-plasma one. So the same low density can be drawn in one window and missing in another.";
    const LACK = "A record without a velocity or a density counts as no solar wind. The page does not know whether the plasma was too thin there or the measurement is missing. In the solar wind, where more than half of the records are like that, the temperature is the hot-plasma analyzer's, which can read far too high there. Where fewer are, there is no temperature at those records.";
    const at = (i, s) => new Date(Date.UTC(2005, 6, 1, 11) + 48e3 * i + s * 1e3).toISOString(), I = Array.from({ length: 60 }, (_, i) => i), F = "-1.0E31";
    const masked = async (gone, what) => {                  // which records lack it; the hot-plasma analyzer has 600 eV throughout
      ROWS.GE_H0_CPI = I.map(i => `${at(i, -24)},${gone(i) && what === "v" ? `${F},${F},${F}` : "-400,0,0"},100000,${gone(i) && what === "n" ? F : 5}`).join("\n"); ROWS.GE_K0_CPI = I.map(i => `${at(i, 0)},0,0,0,0,0,5,600,-390,0`).join("\n");
      const r = await open("geotail", "2005-07-01T12:00:00Z"); ROWS.GE_K0_CPI = wasK; ROWS.GE_H0_CPI = wasH;
      const T = new Map(Array.from(r.sv.cpiT.t, (t, k) => [Math.round((t - r.sv.cpiT.t[0]) / 48), r.from("cpiT")[k]])); return { r, of: (i) => T.get(i) || null };
    };
    for (const what of ["v", "n"]) {
      const name = what === "v" ? "velocity" : "density", few = await masked(i => i >= 28 && i < 33, what), many = await masked(i => i >= 27 && i < 33, what);
      same([few.of(30), few.of(27), few.of(33)], [null, DEFINITIVE, DEFINITIVE], `five records of the wind without a ${name}: no temperature there, and the definitive file's beside them`);
      same([many.of(30), many.of(20)], [HOT, DEFINITIVE], `six of eleven without a ${name}: the hot-plasma analyzer's`);
      same([many.r.notes.includes(LACK), (many.r.sv.cpiT.limits || "").includes(LACK), many.r.notes.includes(THIN), many.r.sv.dis.limits], [true, true, true, THIN], "the window's note and a saved file say so");
    }
    const thin = async (more) => {                           // 0.3 cm⁻³ and nothing else; and with one velocity an hour and a half later
      ROWS.GE_H0_CPI = ""; ROWS.GE_K0_CPI = [...I.map(i => `${at(i, 0)},0.3,0,0,0,0,0,0,0,0`), ...more].join("\n"); const r = await open("geotail", "2005-07-01T12:00:00Z"); ROWS.GE_K0_CPI = wasK; ROWS.GE_H0_CPI = wasH; return r;
    };
    const lone = await thin([]), beside = await thin([`${at(120, 0)},5,900,-400,0,0,0,0,0,0`]);
    same([lone.times("dis").length, beside.times("dis").length, lone.sv.dis.limits, lone.notes.includes(THIN), lone.notes.includes("eleven")], [60, 1, THIN, true, false], "a low density without a velocity is drawn where nothing else is, and goes where a velocity is in the window: said, and nothing of the temperature where there is none");
    ok(about.includes("The same can happen where more than half of the definitive file's records within about ten minutes have no velocity or no density, because such a record counts as no solar wind."), "\"About the data\" says it too");
  }
  // The definitive file alone in a window: a record's length is not known from its neighbors, and is that of its year.
  const kept = ROWS.GE_H0_CPI; ROWS.GE_H0_CPI = "2005-06-01T12:00:00.000Z,-400,0,0,100000,5.000\n2006-06-01T12:00:00.000Z,-400,0,0,100000,5.000";
  for (const [y, t] of [[2005, "12:00:24.000"], [2006, "12:00:49.500"]]) { w = await open("geotail", `${y}-06-01T12:00:00Z`); same(w.times("dis"), [t], `${y}: one record of the definitive file`); }
  // The definitive file with densities and no velocity, and the key parameters' velocities hours later
  ROWS.GE_H0_CPI = kept.split("\n").filter(r => /^2008-02-14T0[34]/.test(r)).map(r => r.replace(/Z,.*,/, "Z,-1.0E31,-1.0E31,-1.0E31,-1.0E31,")).join("\n");
  w = await open("geotail", "2008-02-14T06:00:00Z"); same([w.banner.split(". ")[0], /CPI's definitive file has no velocity in this window\./.test(w.notes)], ["CPI's definitive file (GE_H0_CPI) has no velocity in this window", true], "a definitive file without a velocity is not an empty one"); ROWS.GE_H0_CPI = kept;

  // ── THEMIS-C's energies ──
  const energies = (r, ds) => { const s = r.sv[ds]; return s ? Array.from(s.etab.subarray(s.eidx[0] * 32, s.eidx[0] * 32 + s.etabN[s.eidx[0]])) : []; };
  /** Every drawn energy against the file's channel of the same number. (A channel that is empty in this one record, at the top, is not drawn.) */
  const holds = (r, ds, v, atLeast, what) => { const e = energies(r, ds); ok(e.length >= atLeast, `${what}: ${e.length} channels`); near(e, FILE[v].slice(0, e.length), 2e-4, what); };
  w = await open("thc", "2008-02-26T05:00:00Z");
  holds(w, "isp", "thc_peir", 23, "THEMIS-C's ions, reduced mode"); holds(w, "esp", "thc_peer", 31, "THEMIS-C's electrons, reduced mode");
  same(w.times("isp"), ["04:50:01.114"], "THEMIS's records stay: the ESA files say of their times that they are the centers");
  w = await open("thc", "2008-02-26T05:00:00Z", { without: ["THC_L2_ESA@2", "THC_L2_ESA@3"] });
  holds(w, "isp", "thc_ptirf", 20, "THEMIS-C's ions, GMOM"); holds(w, "esp", "thc_pterf", 28, "THEMIS-C's electrons, GMOM");
  w = await open("thc", "2008-02-26T05:00:00Z", { without: ["THC_L2_ESA@2", "THC_L2_ESA@3", "THC_L2_GMOM@2", "THC_L2_GMOM@3"] });
  holds(w, "isp", "thc_peif", 31, "THEMIS-C's ions, full mode");
  // GMOM's other ion sweep has the 32-channel one's energies below its 25 keV
  const was = ROWS["THC_L2_GMOM@2"]; ROWS["THC_L2_GMOM@2"] = `2008-02-26T04:50:02.617Z,${Array.from({ length: 48 }, (_, i) => 1000 + i).join(",")}`;
  w = await open("thc", "2008-02-26T05:00:00Z", { without: ["THC_L2_ESA@2"] }); holds(w, "isp", "thc_peif", 31, "THEMIS-C's ions, GMOM with 48 channels"); ROWS["THC_L2_GMOM@2"] = was;

  console.log(`${passes} checks passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log(`  FAIL ${e.stack}`); process.exit(1); });
