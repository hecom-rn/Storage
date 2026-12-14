import AsyncStorage from '@react-native-async-storage/async-storage';

const prefixs = {};
let defaultPrefix = null;

export let defaultSeperator = '$';

export function setPrefix(key, value, isDefault = false) {
    if (value !== null && value !== undefined) {
        const prefix = Array.isArray(value) ? value : [value];
        prefixs[key] = prefix;
        if (isDefault) {
            defaultPrefix = key;
        }
    } else {
        delete prefixs[key];
        if (defaultPrefix === key) {
            defaultPrefix = null;
        }
    }
}

export function set(keys, content, prefix = undefined) {
    if (content === null || content === undefined) {
        return remove(keys, prefix);
    }
    const value = JSON.stringify(content);
    let key;
    try {
        key = generateKey(keys, prefix);
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve();
        }
        return Promise.reject(e);
    }
    return AsyncStorage.setItem(key, value);
}

export function get(keys, prefix = undefined) {
    let key;
    try {
        key = generateKey(keys, prefix);
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve(undefined);
        }
        return Promise.reject(e);
    }
    return AsyncStorage.getItem(key)
        .then(result => JSON.parse(result));
}

export function remove(keys, prefix = undefined) {
    let key;
    try {
        key = generateKey(keys, prefix);
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve();
        }
        return Promise.reject(e);
    }
    return AsyncStorage.removeItem(key);
}

export function merge(keys, content, prefix = undefined) {
    const value = JSON.stringify(content);
    let key;
    try {
        key = generateKey(keys, prefix);
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve();
        }
        return Promise.reject(e);
    }
    return AsyncStorage.mergeItem(key, value);
}

export function clear(keys, prefix = undefined) {
    let keyPrefix;
    try {
        keyPrefix = generateKey(keys, prefix);
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve();
        }
        return Promise.reject(e);
    }
    return AsyncStorage.getAllKeys()
        .then(result => {
            const filteredKeys = result.filter(item => item.startsWith(keyPrefix));
            return AsyncStorage.multiRemove(filteredKeys);
        });
}

export function getStartsWith(keys, prefix = undefined) {
    let keyPrefix;
    try {
        keyPrefix = generateKey(keys, prefix);
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve([]);
        }
        return Promise.reject(e);
    }
    return AsyncStorage.getAllKeys()
        .then(result => {
            const filteredKeys = result.filter(item => item.startsWith(keyPrefix));
            return AsyncStorage.multiGet(filteredKeys);
        }).then(result => result.map(i => {
                const key = i[0];
                const value = JSON.parse(i[1]);
                const oriKeys = Array.isArray(keys) ? keys : [keys];
                const end = key.slice(keyPrefix.length + defaultSeperator.length).split(defaultSeperator);
                return {
                    oriKey: oriKeys.concat(end),
                    value
                }
            })
        )
}

export function getKeys(keys, prefix = undefined) {
    let keyPrefix;
    try {
        keyPrefix = generateKey(keys, prefix);
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve([]);
        }
        return Promise.reject(e);
    }
    return AsyncStorage.getAllKeys()
        .then(result => {
            const filteredKeys = result.filter(item => item.startsWith(keyPrefix));
            return AsyncStorage.multiGet(filteredKeys);
        })
        .then(result => result.map(i => JSON.parse(i[1])));
}

export function multiGet(keys, prefix = undefined) {
    let realKeys;
    try {
        realKeys = keys.map(key => generateKey(key, prefix));
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve([]);
        }
        return Promise.reject(e);
    }
    return AsyncStorage.multiGet(realKeys)
        .then(result => result.map(i => JSON.parse(i[1])));
}

export function multiSet(keys, values, prefix = undefined) {
    let keyValuePairs;
    try {
        keyValuePairs = keys.map((key, index) => {
            return [generateKey(key, prefix), JSON.stringify(values[index])];
        });
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve();
        }
        return Promise.reject(e);
    }
    return AsyncStorage.multiSet(keyValuePairs);
}

export function multiRemove(keys, prefix = undefined) {
    let realKeys;
    try {
        realKeys = keys.map(key => generateKey(key, prefix));
    } catch (e) {
        if (isPrefixNotSetError(e)) {
            return Promise.resolve();
        }
        return Promise.reject(e);
    }
    return AsyncStorage.multiRemove(realKeys);
}

// 分区前缀未注册时（登出/会话过期瞬间 __user__ 前缀被注销，或启动初始化前）
// generateKey 会同步 throw，异常直接穿透到调用方同步栈（构造函数/回调）导致
// fatal 崩溃。1.2.0 起各公开函数统一把该异常转为 rejected promise，
// 使调用方已有的 .catch 能按预期接住
//
// 读接口（get/getKeys/getStartsWith/multiGet）进一步对「分区未注册」兜底空值：
// 未登录态本就没有用户分区数据，undefined/[] 是真实语义。rejected promise 在
// 调用方无 .catch 时仍会以 unhandled rejection 冒泡上报 Sentry
// （Sentry CRMPLUS-2BR：登录失败流程的登录任务/首页组件在窗口期读分区，
// count=398/users=368），兜底后整组收敛。
//
// 写接口（set/remove/merge/clear/multiSet/multiRemove）1.2.2 起同样对
// 「分区未注册」降级 no-op resolve：分区不存在时写入本就无处落盘（数据结果
// 与 reject 时代完全一致），保持 reject 只会让未接 .catch 的调用方沿业务链
// 升级故障——登录链上的登录任务（组织架构/工作台缓存写）会把该 rejection 经
// LoginProcess.mark(false) 上报为「登录失败」（Sentry CRMPLUS-1B8A：
// biz=loginFail count=28/users=26，用户可见技术报错 toast），与读接口的
// 兜底对称：未登录窗口的读写均为无主操作，统一降级不产生 rejection。
// remove/clear 对不存在分区本就是幂等空操作，语义无损。
function isPrefixNotSetError(e) {
    return (
        e instanceof Error &&
        (/ is not set previously$/.test(e.message) ||
            e.message === 'you must set a default prefix at least')
    );
}

function generateKey(keys, prefix) {
    const key = Array.isArray(keys) ? keys : [keys];
    let prefixItems;
    if (prefix) {
        if (!prefixs[prefix]) {
            throw new Error('prefix ' + prefix + ' is not set previously');
        } else {
            prefixItems = prefixs[prefix];
        }
    } else {
        if (!defaultPrefix || !prefixs[defaultPrefix]) {
            throw new Error('you must set a default prefix at least');
        } else {
            prefixItems = prefixs[defaultPrefix];
        }
    }
    return [...prefixItems, ...key].join(defaultSeperator);
}
